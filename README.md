# Homebridge Tesla Sentry Cameras

A Homebridge plugin that attempts to expose Tesla Sentry Mode cameras to HomeKit.

## ⚠️ Important Notes

This plugin is **experimental** and may not work as Tesla does not officially provide access to live camera feeds through their API. The plugin attempts various streaming protocols and endpoints to establish a connection.

## Features

- Exposes all 6 Tesla cameras to HomeKit (Front, Left/Right Repeater, Left/Right Pillar, Backup)
- Supports Tesla Developer API authentication
- Attempts multiple streaming protocols (WebSocket, RTSP, HTTP/HLS)
- Shows test pattern when camera feed is unavailable
- Motion sensor integration for Sentry Mode events (planned)

## Prerequisites

- Homebridge v1.3.0 or later
- Node.js v14.0.0 or later
- ffmpeg installed on your system
- Tesla Developer API access (register at https://developer.tesla.com)
- Tesla refresh token

## Installation

1. Install the plugin:
```bash
npm install -g homebridge-tesla-sentry-cameras
```

2. Configure the plugin in your Homebridge `config.json` or through the UI.

## Configuration

Add this to your Homebridge `config.json`:

```json
{
  "platforms": [
    {
      "platform": "TeslaSentryCameras",
      "name": "Tesla Sentry Cameras",
      "clientId": "YOUR_TESLA_CLIENT_ID",
      "clientSecret": "YOUR_TESLA_CLIENT_SECRET",
      "refreshToken": "YOUR_TESLA_REFRESH_TOKEN",
      "region": "na",
      "wakeOnView": true,
      "cameraQuality": "high",
      "enableMotionAlerts": false
    }
  ]
}
```

### Configuration Options

- `clientId` - Your Tesla Developer API Client ID
- `clientSecret` - Your Tesla Developer API Client Secret  
- `refreshToken` - Your Tesla API Refresh Token
- `region` - Your Tesla account region (na, eu, apac)
- `wakeOnView` - Automatically wake vehicle when viewing cameras (default: true)
- `cameraQuality` - Default stream quality: high (1080p), medium (720p), low (480p)
- `enableMotionAlerts` - Enable motion detection from Sentry Mode events (default: false)

## Getting Tesla API Credentials

1. Register for a Tesla Developer account at https://developer.tesla.com
2. Create a new application to get your Client ID and Client Secret
3. Use a tool like [Tesla Auth](https://github.com/adriankumpf/tesla_auth) to obtain a refresh token

## Troubleshooting

- If cameras show "No Response", ensure your vehicle is awake
- The plugin will show a test pattern if it cannot connect to the actual camera feed
- Check Homebridge logs for connection attempts and errors
- Tesla frequently changes their API, so this plugin may stop working without notice

## Known Limitations

- Tesla does not officially support third-party access to camera feeds
- Streaming may not work at all depending on your vehicle and region
- High battery drain when actively viewing cameras
- Significant delay in video feed (if it works)

## Development

```bash
# Clone the repository
git clone https://github.com/yourusername/homebridge-tesla-sentry-cameras.git
cd homebridge-tesla-sentry-cameras

# Install dependencies
npm install

# Build the plugin
npm run build

# Watch for changes
npm run watch
```

## License

MIT

## Disclaimer

This plugin is not affiliated with, endorsed by, or connected to Tesla, Inc. Use at your own risk.