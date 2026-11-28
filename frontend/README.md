# SensorWatch dashboard (React)

Administrator dashboard for the SensorWatch API (`backend/devices_query/app.py`).

## Run locally

    npm install
    npm run dev          # http://localhost:5173

With `API_URL` empty in `public/config.js` the app runs on demo data (login: admin / admin123).
To use the real API, set the `ApiUrl` output of the compute-api stack:

    window.SENSORWATCH_CONFIG = { API_URL: 'https://xxxx.execute-api.us-east-1.amazonaws.com/prod' };

## Create the administrator account

    cd backend
    python scripts/create_admin.py --user admin --password "a-strong-password"

## Deploy to the S3 website bucket (DashboardBucketName output)

    npm run build
    aws s3 sync dist/ s3://<DashboardBucketName> --delete --region us-east-1

The API URL can be changed later by uploading a new `config.js` to the bucket, no rebuild needed.
Set the stack parameter `AllowedOrigin` to the `DashboardUrl` output so CORS accepts the dashboard.
