# KeyAuth Web Management Panel

A web-based API interface for KeyAuth Seller commands, converted from the Discord bot.

## Installation

```bash
npm install
```

## Start Commands

```bash
# Start the server
npm start

# Or directly
node server.js
```

## API Endpoints

| Endpoint | Params | Description |
|----------|--------|-------------|
| `/api/setseller` | `sellerkey`, `id` | Set your seller key |
| `/api/activate` | `username`, `license`, `password`, `id` | Activate a license |
| `/api/add` | `expiry`, `level`, `amount`, `id`, `licensemask` | Generate license keys |
| `/api/del` | `license`, `id` | Delete a license key |
| `/api/deluser` | `username`, `id` | Delete a user |
| `/api/extend` | `username`, `subname`, `expiry`, `id` | Extend user subscription |
| `/api/banuser` | `user`, `reason`, `id` | Ban a user |
| `/api/unbanuser` | `user`, `id` | Unban a user |
| `/api/getuser` | `user`, `id` | Get user information |
| `/api/allusers` | `id` | Get all users |
| `/api/allkeys` | `id` | Get all license keys |
| `/api/invalidatehw` | `user`, `id` | Invalidate user HWID |
| `/api/setlog` | `webhook`, `id` | Set Discord webhook for logging |
| `/api/getlog` | `id` | Get current webhook |

## Response Format

All endpoints return JSON:
```json
{
  "success": true,
  "message": "Operation result message"
}
```

## Usage

1. Set your seller key: `/api/setseller?sellerkey=YOURKEY&id=admin123`
2. Make other API calls with the same `id` parameter for authentication

## UI Access

Open `http://localhost:3000` in your browser for the web management panel.