# Anime Host Service

A REST API service built with Express.js, featuring MongoDB integration and HTTPS support.

## Features

- Express.js REST API
- MongoDB database integration
- Multiple router files for different endpoints
- HTTP/HTTPS server support
- SSL certificate upload capability
- CORS and security middleware

## Installation

1. Install dependencies:
```bash
npm install
```

2. Copy environment variables:
```bash
cp .env.example .env
```

3. Configure your environment variables in `.env`

## Usage

### Development
```bash
npm run dev
```

### Production
```bash
npm start
```

## API Endpoints

- `/api/anime` - Anime-related endpoints
- `/api/users` - User management endpoints
- `/api/episodes` - Episode management endpoints

## Start rclone service
```bash
rclone rcd --rc-allow-origin="http://localhost:3001" --rc-no-auth
```


## HTTPS Setup

1. Place your SSL certificates in the `certs/` directory
2. Update the certificate paths in your `.env` file
3. Set `HTTPS_ENABLED=true` in your `.env` file
4. Restart the server

## Project Structure

```
├── server.js              # Main server file
├── config/                # Configuration files
│   ├── database.js        # MongoDB connection
│   └── ssl.js            # SSL certificate handling
├── routes/                # API route files
│   ├── anime.js          # Anime routes
│   ├── users.js          # User routes
│   └── episodes.js       # Episode routes
├── middleware/            # Custom middleware
├── models/               # MongoDB models
├── certs/                # SSL certificates directory
└── uploads/              # File uploads directory
```
