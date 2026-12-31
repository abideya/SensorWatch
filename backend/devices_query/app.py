"""REST API behind API Gateway.

Public (API Gateway route /auth/login, no token):
  POST /auth/login    {"email", "password"}
  POST /auth/login    {"action": "signup", "user_id", "email", "password", "name", "role", "invite_code"?}
                      (sign-up shares the public login route, so the CloudFormation templates are unchanged)
ADMIN:
  GET/POST /devices, GET/PATCH /devices/{id}, GET /devices/{id}/measurements, GET /devices/{id}/stats
  GET /alerts                     (?status=, &device_id=, &limit= per status)
  POST /alerts/{id}/ack
  POST /alerts/{id}/assign        {"technician_id", "due_minutes"}
  POST /alerts/assign             {"alert_ids": [..50], "technician_id", "due_minutes"}
  GET/POST /technicians           (POST creates a complete technician account, with photo)
  GET /stats
TECHNICIAN:
  GET /alerts                     only the alerts assigned to the caller, with the sensor's current values
  POST /alerts/{id}/outcome       {"outcome": IN_PROGRESS | RESOLVED | UNRESOLVED, "note"}
Any signed-in user:
  GET /me, PUT /me                profile and photo
"""
import json
import os
import re
from datetime import datetime, timedelta, timezone

from boto3.dynamodb.conditions import Attr, Key
from botocore.exceptions import ClientError

from common import db, http, jwt_utils, logs, stats, validation

TOKEN_TTL_SECONDS = 24 * 3600  # 24 hours
DEVICE_STATUSES = ("ACTIVE", "INACTIVE")
ALERT_STATUSES = ("OPEN", "IN_PROGRESS", "UNRESOLVED", "RESOLVED", "ACKNOWLEDGED")
ACTIVE_ALERTS = ("OPEN", "IN_PROGRESS", "UNRESOLVED")
OUTCOMES = ("IN_PROGRESS", "RESOLVED", "UNRESOLVED")
METRICS = ("temperature", "humidity", "battery")
EMAIL_RE = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]+$")
PHOTO_PREFIX = "data:image/jpeg;base64,"
PHOTO_MAX = 100_000           # characters: a 192x192 JPEG is about 15 000
DEFAULT_DUE_MINUTES = 240
BUILDING_RE = re.compile(r"^TH-B(\d+)-")


# ------------------------------------------------------------------ helpers
def _body(event):
    try:
        body = json.loads(event.get("body") or "{}")
    except ValueError:
        raise http.ApiError(400, "INVALID_JSON", "The request body is not valid JSON") from None
    if not isinstance(body, dict):
        raise http.ApiError(400, "INVALID_JSON", "The request body must be a JSON object")
    return body


def _int_param(params, name, default, low, high):
    raw = params.get(name)
    if raw is None:
        return default
    try:
        value = int(raw)
    except ValueError:
        raise http.ApiError(400, "VALIDATION_ERROR", f"'{name}' must be an integer", name) from None
    if not low <= value <= high:
        raise http.ApiError(400, "VALIDATION_ERROR", f"'{name}' must be between {low} and {high}", name)
    return value


def _text(body, field, required=True, maximum=100):
    value = body.get(field)
    if value is None:
        if required:
            raise http.ApiError(400, "VALIDATION_ERROR", f"Missing required field '{field}'", field)
        return None
    if not isinstance(value, str) or not value.strip() or len(value) > maximum:
        raise http.ApiError(400, "VALIDATION_ERROR", f"'{field}' must be a non-empty string (max {maximum})", field)
    return value.strip()


def _period(params, default_hours=24):
    """(start, end) as second-resolution ISO strings."""
    try:
        if params.get("from"):
            start = validation.parse_timestamp(params["from"], "from")
            end = validation.parse_timestamp(params["to"], "to") if params.get("to") else datetime.now(timezone.utc)
        else:
            hours = _int_param(params, "hours", default_hours, 1, 720)
            end = validation.parse_timestamp(params["to"], "to") if params.get("to") else datetime.now(timezone.utc)
            start = end - timedelta(hours=hours)
    except validation.ValidationError as exc:
        raise http.ApiError(400, "VALIDATION_ERROR", str(exc), exc.field) from None
    if start > end:
        raise http.ApiError(400, "VALIDATION_ERROR", "'from' must be before 'to'", "from")
    fmt = "%Y-%m-%dT%H:%M:%SZ"
    return start.strftime(fmt), end.strftime(fmt)


def _device_or_404(device_id):
    device = db.table("DEVICES_TABLE").get_item(Key={"device_id": device_id}).get("Item")
    if not device:
        raise http.ApiError(404, "NOT_FOUND", f"Device '{device_id}' not found")
    return device


def _view(device, state):
    state = state or {}
    return {
        "device_id": device["device_id"], "location": device.get("location"), "type": device.get("type"),
        "status": device.get("status", "ACTIVE"), "source": device.get("source"),
        "created_at": device.get("created_at") or device.get("registered_at"),
        "last_seen": device.get("last_seen"),
        "state": db.derive_state(state, device.get("status", "ACTIVE")),
        "open_alerts": int(state.get("open_alerts", 0)),
        "last_values": state.get("last_values"),
    }


def _user(event):
    return ((event.get("requestContext") or {}).get("authorizer") or {}).get("user_id", "unknown")


# ------------------------------------------------------------------ accounts
def _claims(event):
    ctx = (event.get("requestContext") or {}).get("authorizer") or {}
    return ctx.get("user_id", "unknown"), ctx.get("role")


def _users_by_email(email):
    return db.scan_all(db.table("USERS_TABLE"), FilterExpression=Attr("email").eq(email))


def _session(user):
    token = jwt_utils.sign({"sub": user["user_id"], "role": user.get("role", "")},
                           os.environ["JWT_SECRET"], TOKEN_TTL_SECONDS)
    return {"token": token, "token_type": "Bearer", "expires_in": TOKEN_TTL_SECONDS,
            "role": user.get("role"), "name": user.get("name") or user["user_id"]}


def _photo(value):
    if value in (None, ""):
        return None
    if not isinstance(value, str) or not value.startswith(PHOTO_PREFIX) or len(value) > PHOTO_MAX:
        raise http.ApiError(400, "VALIDATION_ERROR", "'photo' must be a small JPEG image", "photo")
    return value


def _buildings(value):
    if value in (None, []):
        return []
    if not isinstance(value, list) or not all(isinstance(b, int) and 1 <= b <= 999 for b in value):
        raise http.ApiError(400, "VALIDATION_ERROR", "'buildings' must be a list of building numbers", "buildings")
    return sorted(set(value))


def _create_user(body, role):
    email = (_text(body, "email", maximum=254) or "").lower()
    if not EMAIL_RE.match(email):
        raise http.ApiError(400, "VALIDATION_ERROR", "Enter a valid e-mail address", "email")
    password = body.get("password")
    if not isinstance(password, str) or not 8 <= len(password) <= 128:
        raise http.ApiError(400, "VALIDATION_ERROR", "Password must have 8 to 128 characters", "password")
    user = {"user_id": email, "email": email, "role": role, "name": _text(body, "name"),
            "password_hash": jwt_utils.hash_password(password), "created_at": db.iso_now()}
    for field in ("phone", "specialty"):
        if body.get(field):
            user[field] = _text(body, field, maximum=60)
    if body.get("photo"):
        user["photo"] = _photo(body["photo"])
    if body.get("buildings"):
        user["buildings"] = _buildings(body["buildings"])
    conflict = http.ApiError(409, "CONFLICT", "An account with this e-mail already exists", "email")
    if _users_by_email(email):
        raise conflict
    try:
        db.table("USERS_TABLE").put_item(Item=user, ConditionExpression="attribute_not_exists(user_id)")
    except ClientError as exc:
        if db.is_conditional_failure(exc):
            raise conflict from None
        raise
    if role == "TECHNICIAN":
        _subscribe(user)
    return user


def _subscribe(user):
    """E-mail subscription filtered on technician_id. AWS sends a confirmation link first."""
    try:
        db.client("sns").subscribe(
            TopicArn=os.environ["TECHNICIAN_TOPIC_ARN"], Protocol="email", Endpoint=user["email"],
            Attributes={"FilterPolicy": json.dumps({"technician_id": [user["user_id"]]})})
    except Exception as exc:
        logs.log("WARNING", "technician_subscribe_failed", user=user["user_id"], error=str(exc))


def _admin_invite_code():
    """SSM parameter created by the platform owner. Without it, admin sign-up is closed."""
    name = os.environ.get("ADMIN_INVITE_PARAM", "/SensorWatch/admin-invite-code")
    try:
        return db.client("ssm").get_parameter(Name=name, WithDecryption=True)["Parameter"]["Value"]
    except Exception as exc:
        logs.log("WARNING", "invite_code_unavailable", error=str(exc))
        return None


def signup(body):
    role = body.get("role")
    if role not in ("ADMIN", "TECHNICIAN"):
        raise http.ApiError(400, "VALIDATION_ERROR", "Choose a role", "role")
    if role == "ADMIN":
        expected = _admin_invite_code()
        if not expected or body.get("invite_code") != expected:
            raise http.ApiError(403, "INVALID_INVITE", "The administrator invite code is not correct", "invite_code")
    # a public request can only set these fields
    allowed = {k: body.get(k) for k in ("email", "password", "name")}
    return 201, _session(_create_user(allowed, role))


def login(event):
    body = _body(event)
    if body.get("action") == "signup":
        return signup(body)
    email, password = body.get("email"), body.get("password")
    if not isinstance(email, str) or not isinstance(password, str) or not email.strip() or not password:
        raise http.ApiError(400, "VALIDATION_ERROR", "'email' and 'password' are required")
    users = _users_by_email(email.strip().lower())
    if len(users) != 1 or not jwt_utils.verify_password(password, users[0].get("password_hash", "")):
        raise http.ApiError(401, "INVALID_CREDENTIALS", "Invalid email or password")
    return 200, _session(users[0])


def _profile(user):
    return {"user_id": user["user_id"], "name": user.get("name"), "email": user.get("email"),
            "role": user.get("role"), "phone": user.get("phone"), "specialty": user.get("specialty"),
            "buildings": user.get("buildings", []), "photo": user.get("photo")}


def get_me(event):
    user = db.table("USERS_TABLE").get_item(Key={"user_id": _user(event)}).get("Item")
    if not user:
        raise http.ApiError(404, "NOT_FOUND", "Account not found")
    return 200, _profile(user)


def put_me(event):
    photo = _photo(_body(event).get("photo"))
    kwargs = {"UpdateExpression": "SET photo = :p", "ExpressionAttributeValues": {":p": photo}} if photo \
        else {"UpdateExpression": "REMOVE photo"}
    user = db.table("USERS_TABLE").update_item(
        Key={"user_id": _user(event)}, ConditionExpression="attribute_exists(user_id)",
        ReturnValues="ALL_NEW", **kwargs)["Attributes"]
    return 200, _profile(user)


def create_technician(event):
    return 201, _profile(_create_user(_body(event), "TECHNICIAN"))


# ------------------------------------------------------------------ devices
def list_devices(event):
    params = event.get("queryStringParameters") or {}
    devices = db.scan_all(db.table("DEVICES_TABLE"))
    states = db.get_states([d["device_id"] for d in devices])
    views = []
    for device in devices:
        view = _view(device, states.get(device["device_id"]))
        view["last_measurement_at"] = (view.get("last_values") or {}).get("timestamp")
        views.append(view)
    views.sort(key=lambda v: v["device_id"])
    wanted = params.get("state")
    if wanted:
        views = [v for v in views if v["state"] == wanted.upper()]
    return 200, {"count": len(views), "items": views}


def create_device(event):
    body = _body(event)
    try:
        device_id = validation.validate_device_id(body.get("device_id"))
    except validation.ValidationError as exc:
        raise http.ApiError(400, "VALIDATION_ERROR", str(exc), exc.field) from None
    location, device_type = _text(body, "location"), _text(body, "type")
    status = body.get("status", "ACTIVE")
    if status not in DEVICE_STATUSES:
        raise http.ApiError(400, "VALIDATION_ERROR", f"'status' must be one of {', '.join(DEVICE_STATUSES)}", "status")
    try:  # a device auto-registered by the first measurement can still be completed by the administrator
        item = db.table("DEVICES_TABLE").update_item(
            Key={"device_id": device_id},
            UpdateExpression=("SET #loc = :loc, #type = :type, #st = :st, #src = :admin, "
                              "created_at = if_not_exists(created_at, :now)"),
            ConditionExpression="attribute_not_exists(device_id) OR #src = :auto",
            ExpressionAttributeNames={"#loc": "location", "#type": "type", "#st": "status", "#src": "source"},
            ExpressionAttributeValues={":loc": location, ":type": device_type, ":st": status,
                                       ":admin": "admin", ":auto": "auto", ":now": db.iso_now()},
            ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as exc:
        if db.is_conditional_failure(exc):
            raise http.ApiError(409, "CONFLICT", f"Device '{device_id}' already exists") from None
        raise
    return 201, _view(item, None)


def get_device(event, device_id):
    device = _device_or_404(device_id)
    state = db.get_states([device_id]).get(device_id)
    latest = db.table("MEASUREMENTS_TABLE").query(
        KeyConditionExpression=Key("device_id").eq(device_id), ScanIndexForward=False, Limit=1).get("Items", [])
    view = _view(device, state)
    view["latest_measurement"] = {k: v for k, v in latest[0].items() if k != "expires_at"} if latest else None
    return 200, view


def patch_device(event, device_id):
    body = _body(event)
    updates = {}
    if "location" in body:
        updates["location"] = _text(body, "location")
    if "type" in body:
        updates["type"] = _text(body, "type")
    if "status" in body:
        if body["status"] not in DEVICE_STATUSES:
            raise http.ApiError(400, "VALIDATION_ERROR",
                                f"'status' must be one of {', '.join(DEVICE_STATUSES)}", "status")
        updates["status"] = body["status"]
    if not updates:
        raise http.ApiError(400, "VALIDATION_ERROR", "Provide at least one of: location, type, status")
    names = {f"#f{i}": field for i, field in enumerate(updates)}
    values = {f":v{i}": value for i, value in enumerate(updates.values())}
    expression = "SET " + ", ".join(f"#f{i} = :v{i}" for i in range(len(updates)))
    try:
        item = db.table("DEVICES_TABLE").update_item(
            Key={"device_id": device_id}, UpdateExpression=expression,
            ConditionExpression="attribute_exists(device_id)",
            ExpressionAttributeNames=names, ExpressionAttributeValues=values, ReturnValues="ALL_NEW",
        )["Attributes"]
    except ClientError as exc:
        if db.is_conditional_failure(exc):
            raise http.ApiError(404, "NOT_FOUND", f"Device '{device_id}' not found") from None
        raise
    return 200, _view(item, db.get_states([device_id]).get(device_id))


def device_measurements(event, device_id):
    params = event.get("queryStringParameters") or {}
    _device_or_404(device_id)
    start, end = _period(params)
    limit = _int_param(params, "limit", 1000, 1, 5000)
    items = db.query_all(
        db.table("MEASUREMENTS_TABLE"), limit=limit, ScanIndexForward=False,  # newest first, then reversed
        KeyConditionExpression=Key("device_id").eq(device_id) & Key("timestamp").between(start, end))
    items = [{k: v for k, v in item.items() if k != "expires_at"} for item in reversed(items)]
    return 200, {"device_id": device_id, "from": start, "to": end, "count": len(items), "items": items}


def device_stats(event, device_id):
    params = event.get("queryStringParameters") or {}
    _device_or_404(device_id)
    start, end = _period(params)
    items = db.query_all(
        db.table("MEASUREMENTS_TABLE"),
        KeyConditionExpression=Key("device_id").eq(device_id) & Key("timestamp").between(start, end),
        ProjectionExpression="temperature, humidity, battery")
    low, high = db.alert_bounds(start, end)
    anomalies = db.query_count(
        db.table("DATA_TABLE"), IndexName="gsi2",
        KeyConditionExpression=Key("gsi2pk").eq(f"DEVICE#{device_id}") & Key("gsi2sk").between(low, high))
    result = {"device_id": device_id, "from": start, "to": end, "anomalies": anomalies}
    for metric in METRICS:
        result[metric] = stats.summarize([i[metric] for i in items])
    return 200, result


def _location(device_id):
    match = BUILDING_RE.match(device_id)
    return f"Building {int(match.group(1))}" if match else None


def _alert_view(item):
    view = db.public_item(item)
    view["location"] = _location(item["device_id"])
    return view


def _batch_get(keys):
    table_name, items = os.environ["DATA_TABLE"], []
    for start in range(0, len(keys), 100):
        request = {table_name: {"Keys": keys[start:start + 100]}}
        while request:
            response = db.resource().batch_get_item(RequestItems=request)
            items.extend(response.get("Responses", {}).get(table_name, []))
            request = response.get("UnprocessedKeys") or None
    return items


def _my_alerts(user_id):
    """Alerts assigned to one technician, through the TECH#<id> pointer items."""
    pointers = db.query_all(db.table("DATA_TABLE"), KeyConditionExpression=Key("pk").eq(f"TECH#{user_id}"))
    alerts = _batch_get([{"pk": p["sk"], "sk": "META"} for p in pointers])
    alerts = [a for a in alerts if a.get("assigned_to") == user_id]
    states = db.get_states({a["device_id"] for a in alerts})
    views = []
    for alert in sorted(alerts, key=lambda a: a["created_at"], reverse=True):
        view = _alert_view(alert)
        view["last_values"] = states.get(alert["device_id"], {}).get("last_values")
        views.append(view)
    return views


def list_alerts(event):
    params = event.get("queryStringParameters") or {}
    limit = _int_param(params, "limit", 200, 1, 500)
    status = (params.get("status") or "").upper()
    if status and status not in ALERT_STATUSES:
        raise http.ApiError(400, "VALIDATION_ERROR", f"'status' must be one of {', '.join(ALERT_STATUSES)}", "status")
    user_id, role = _claims(event)
    if role == "TECHNICIAN":
        items = [a for a in _my_alerts(user_id) if not status or a["status"] == status]
        return 200, {"count": len(items), "items": items}

    data, items = db.table("DATA_TABLE"), []
    for one in ([status] if status else ALERT_STATUSES):
        if params.get("device_id"):
            items += db.query_all(
                data, limit=limit, IndexName="gsi2", ScanIndexForward=False,
                KeyConditionExpression=Key("gsi2pk").eq(f"DEVICE#{params['device_id']}"),
                FilterExpression=Attr("status").eq(one))
        else:
            items += db.query_all(
                data, limit=limit, IndexName="gsi1", ScanIndexForward=False,
                KeyConditionExpression=Key("gsi1pk").eq(f"ALERT_STATUS#{one}"))
    items.sort(key=lambda a: a["created_at"], reverse=True)
    return 200, {"count": len(items), "items": [_alert_view(i) for i in items]}


def _alert_key(alert_id):
    return {"pk": f"ALERT#{alert_id}", "sk": "META"}


def _transition(alert_id, allowed, fields, remove=(), owner=None):
    """Atomic status change. Returns (before, after). 404 / 409 when it is not allowed."""
    fields = dict(fields, updated_at=db.iso_now())
    if "status" in fields:
        fields["gsi1pk"] = f"ALERT_STATUS#{fields['status']}"
    names = {f"#f{i}": k for i, k in enumerate(fields)}
    values = {f":v{i}": v for i, v in enumerate(fields.values())}
    expression = "SET " + ", ".join(f"#f{i} = :v{i}" for i in range(len(fields)))
    if remove:
        names.update({f"#r{i}": k for i, k in enumerate(remove)})
        expression += " REMOVE " + ", ".join(f"#r{i}" for i in range(len(remove)))
    names["#s"] = "status"
    values.update({f":a{i}": status for i, status in enumerate(allowed)})
    condition = "#s IN (" + ", ".join(f":a{i}" for i in range(len(allowed))) + ")"
    if owner:
        condition += " AND assigned_to = :owner"
        values[":owner"] = owner
    data = db.table("DATA_TABLE")
    try:
        before = data.update_item(
            Key=_alert_key(alert_id), UpdateExpression=expression, ConditionExpression=condition,
            ExpressionAttributeNames=names, ExpressionAttributeValues=values, ReturnValues="ALL_OLD")["Attributes"]
    except ClientError as exc:
        if not db.is_conditional_failure(exc):
            raise
        existing = data.get_item(Key=_alert_key(alert_id)).get("Item")
        if not existing or (owner and existing.get("assigned_to") != owner):
            raise http.ApiError(404, "NOT_FOUND", f"Alert '{alert_id}' not found") from None
        raise http.ApiError(409, "CONFLICT", f"Alert '{alert_id}' is already {existing.get('status')}") from None
    after = {k: v for k, v in before.items() if k not in remove}
    after.update(fields)
    return before, after


def _leave_alert_state(alert):
    """The device leaves the ALERT state once all its alerts are closed."""
    if not alert.get("counts_for_state"):
        return
    try:
        db.table("DATA_TABLE").update_item(
            Key={"pk": f"DEVICE#{alert['device_id']}", "sk": "STATE"},
            UpdateExpression="ADD open_alerts :m", ConditionExpression="open_alerts > :z",
            ExpressionAttributeValues={":m": -1, ":z": 0})
    except ClientError as exc:
        if not db.is_conditional_failure(exc):
            raise


def ack_alert(event, alert_id):
    _, alert = _transition(alert_id, ("OPEN", "UNRESOLVED"),
                           {"status": "ACKNOWLEDGED", "acknowledged_at": db.iso_now(), "acknowledged_by": _user(event)})
    _leave_alert_state(alert)
    return 200, _alert_view(alert)


def _technician_or_404(technician_id):
    user = db.table("USERS_TABLE").get_item(Key={"user_id": technician_id}).get("Item")
    if not user or user.get("role") != "TECHNICIAN":
        raise http.ApiError(404, "NOT_FOUND", f"Technician '{technician_id}' not found")
    return user


def _due(body):
    minutes = body.get("due_minutes", DEFAULT_DUE_MINUTES)
    if isinstance(minutes, bool) or not isinstance(minutes, int) or not 5 <= minutes <= 10080:
        raise http.ApiError(400, "VALIDATION_ERROR", "'due_minutes' must be between 5 and 10080", "due_minutes")
    return (datetime.now(timezone.utc) + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")


def _assign_one(alert_id, technician_id, due_at):
    before, alert = _transition(
        alert_id, ACTIVE_ALERTS,
        {"status": "OPEN", "assigned_to": technician_id, "assigned_at": db.iso_now(), "due_at": due_at},
        remove=("outcome_note", "outcome_by"))
    data = db.table("DATA_TABLE")
    previous = before.get("assigned_to")
    if previous and previous != technician_id:
        data.delete_item(Key={"pk": f"TECH#{previous}", "sk": f"ALERT#{alert_id}"})
    data.put_item(Item={"pk": f"TECH#{technician_id}", "sk": f"ALERT#{alert_id}"})
    return alert


def _dispatch(technician_id, alerts, due_at):
    """One e-mail per assignment, however many alerts it contains."""
    lines = [f"- {a['device_id']} ({_location(a['device_id']) or 'no building'}): {a['reason']}" for a in alerts]
    link = os.environ.get("DASHBOARD_URL", "")
    try:
        db.client("sns").publish(
            TopicArn=os.environ["TECHNICIAN_TOPIC_ARN"],
            Subject=f"[SensorWatch] {len(alerts)} alert(s) assigned to you"[:99],
            Message="\n".join([f"Fix before {due_at} (UTC).", ""] + lines + ["", link]),
            MessageAttributes={"technician_id": {"DataType": "String", "StringValue": technician_id}})
        return True
    except Exception as exc:
        logs.log("WARNING", "technician_notification_failed", technician=technician_id, error=str(exc))
        return False


def assign_alert(event, alert_id):
    body = _body(event)
    technician_id = _text(body, "technician_id", maximum=254)
    _technician_or_404(technician_id)
    due_at = _due(body)
    alert = _assign_one(alert_id, technician_id, due_at)
    return 200, {"alert": _alert_view(alert), "notified": _dispatch(technician_id, [alert], due_at)}


def assign_many(event):
    body = _body(event)
    ids = body.get("alert_ids")
    if not isinstance(ids, list) or not 1 <= len(ids) <= 50 or not all(isinstance(i, str) for i in ids):
        raise http.ApiError(400, "VALIDATION_ERROR", "'alert_ids' must list 1 to 50 alerts", "alert_ids")
    technician_id = _text(body, "technician_id", maximum=254)
    _technician_or_404(technician_id)
    due_at, done = _due(body), []
    for alert_id in ids:
        try:
            done.append(_assign_one(alert_id, technician_id, due_at))
        except http.ApiError as exc:
            if exc.status not in (404, 409):  # closed in the meantime: skip it
                raise
    notified = _dispatch(technician_id, done, due_at) if done else False
    return 200, {"assigned": len(done), "skipped": len(ids) - len(done), "due_at": due_at, "notified": notified}


def alert_outcome(event, alert_id):
    body = _body(event)
    outcome = body.get("outcome")
    if outcome not in OUTCOMES:
        raise http.ApiError(400, "VALIDATION_ERROR", f"'outcome' must be one of {', '.join(OUTCOMES)}", "outcome")
    note = str(body.get("note") or "").strip()[:500]
    if outcome == "UNRESOLVED" and len(note) < 3:
        raise http.ApiError(400, "VALIDATION_ERROR", "Tell the administrator why it could not be fixed", "note")
    user_id = _user(event)
    fields = {"status": outcome, "outcome_by": user_id}
    if note:
        fields["outcome_note"] = note
    if outcome == "IN_PROGRESS":
        fields["started_at"] = db.iso_now()
    if outcome == "RESOLVED":
        fields["resolved_at"] = db.iso_now()
    _, alert = _transition(alert_id, ("OPEN", "IN_PROGRESS"), fields, owner=user_id)
    if outcome == "RESOLVED":
        _leave_alert_state(alert)
    return 200, _alert_view(alert)


def list_technicians(event):
    items = db.query_all(db.table("USERS_TABLE"), IndexName="role-index",
                         KeyConditionExpression=Key("role").eq("TECHNICIAN"))
    return 200, {"count": len(items), "items": [_profile(u) for u in items]}


def fleet_stats(event):
    devices = db.scan_all(db.table("DEVICES_TABLE"), ProjectionExpression="device_id, #st",
                          ExpressionAttributeNames={"#st": "status"})
    states = db.get_states([d["device_id"] for d in devices])
    counts = {"ONLINE": 0, "OFFLINE": 0, "ALERT": 0}
    for device in devices:
        counts[db.derive_state(states.get(device["device_id"]), device.get("status", "ACTIVE"))] += 1
    data = db.table("DATA_TABLE")
    open_alerts = sum(db.query_count(data, IndexName="gsi1",
                                     KeyConditionExpression=Key("gsi1pk").eq(f"ALERT_STATUS#{status}"))
                      for status in ACTIVE_ALERTS)
    daily = None
    for back in (0, 1):  # latest available daily report: today, otherwise yesterday
        day = (datetime.now(timezone.utc) - timedelta(days=back)).strftime("%Y-%m-%d")
        daily = data.get_item(Key={"pk": f"STATS#{day}", "sk": "_FLEET"}).get("Item")
        if daily:
            daily = db.public_item(daily)
            break
    return 200, {"devices_total": len(devices),
                 "active_devices": sum(1 for d in devices if d.get("status") != "INACTIVE"),
                 "states": counts, "open_alerts": open_alerts, "daily_report": daily}


ADMIN, TECH, ANY = ("ADMIN",), ("TECHNICIAN",), ("ADMIN", "TECHNICIAN")
ROUTES = [  # method, path, function, allowed roles (None = public)
    ("POST", r"^/auth/login$", login, None),
    ("GET", r"^/me$", get_me, ANY),
    ("PUT", r"^/me$", put_me, ANY),
    ("GET", r"^/devices$", list_devices, ADMIN),
    ("POST", r"^/devices$", create_device, ADMIN),
    ("GET", r"^/devices/(?P<device_id>[^/]+)$", get_device, ADMIN),
    ("PATCH", r"^/devices/(?P<device_id>[^/]+)$", patch_device, ADMIN),
    ("GET", r"^/devices/(?P<device_id>[^/]+)/measurements$", device_measurements, ADMIN),
    ("GET", r"^/devices/(?P<device_id>[^/]+)/stats$", device_stats, ADMIN),
    ("GET", r"^/alerts$", list_alerts, ANY),
    ("POST", r"^/alerts/assign$", assign_many, ADMIN),
    ("POST", r"^/alerts/(?P<alert_id>[^/]+)/ack$", ack_alert, ADMIN),
    ("POST", r"^/alerts/(?P<alert_id>[^/]+)/assign$", assign_alert, ADMIN),
    ("POST", r"^/alerts/(?P<alert_id>[^/]+)/outcome$", alert_outcome, TECH),
    ("GET", r"^/technicians$", list_technicians, ADMIN),
    ("POST", r"^/technicians$", create_technician, ADMIN),
    ("GET", r"^/stats$", fleet_stats, ADMIN),
]


def _path(event):
    if event.get("resource") == "/auth/login":
        return "/auth/login"
    return "/" + ((event.get("pathParameters") or {}).get("proxy") or "").strip("/")


def handler(event, context):
    method, path = event.get("httpMethod", "GET").upper(), _path(event)
    try:
        for route_method, pattern, function, roles in ROUTES:
            match = re.match(pattern, path)
            if not match or route_method != method:
                continue
            if roles and _claims(event)[1] not in roles:
                raise http.ApiError(403, "FORBIDDEN", "Your role cannot do this")
            status, body = function(event, **match.groupdict())
            return http.response(status, body)
        raise http.ApiError(404, "NOT_FOUND", f"No route for {method} {path}")
    except http.ApiError as exc:
        return http.error_response(exc.status, exc.code, exc.message, exc.field)
    except Exception as exc:
        logs.log("ERROR", "request_failed", method=method, path=path, error=repr(exc))
        logs.emit_metric("ApiFailures")
        return http.error_response(500, "INTERNAL_ERROR", "Internal server error")
