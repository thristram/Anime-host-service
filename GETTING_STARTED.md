# Getting Started with Anime Host Service

## Quick Start

1. **Install Dependencies**
   ```bash
   npm install
   ```

2. **Run Setup Script**
   ```bash
   npm run setup
   ```

3. **Configure Environment**
   - Edit `.env` file with your MongoDB connection string
   - Set other configuration options as needed

4. **Start MongoDB**
   - Make sure MongoDB is running on your system
   - Default connection: `mongodb://localhost:27017/animehost`

5. **Start the Server**
   ```bash
   # Development mode (with auto-restart)
   npm run dev
   
   # Production mode
   npm start
   ```

## API Endpoints

### Health Check
- `GET /health` - Server health status

### Anime Management
- `GET /api/anime` - List all anime
- `GET /api/anime/:id` - Get specific anime
- `POST /api/anime` - Create new anime
- `PUT /api/anime/:id` - Update anime
- `DELETE /api/anime/:id` - Delete anime

### User Management
- `GET /api/users` - List all users
- `GET /api/users/:id` - Get specific user
- `POST /api/users` - Create new user
- `PUT /api/users/:id` - Update user
- `DELETE /api/users/:id` - Delete user
- `POST /api/users/:id/upload-avatar` - Upload user avatar

### Episode Management
- `GET /api/episodes` - List episodes (with filtering)
- `GET /api/episodes/:id` - Get specific episode
- `POST /api/episodes` - Create new episode
- `PUT /api/episodes/:id` - Update episode
- `DELETE /api/episodes/:id` - Delete episode
- `POST /api/episodes/:id/upload-video` - Upload episode video
- `POST /api/episodes/:id/upload-thumbnail` - Upload episode thumbnail

### SSL Certificate Management
- `GET /api/ssl/status` - Get SSL status
- `GET /api/ssl/certificates` - List certificates
- `POST /api/ssl/upload` - Upload SSL certificates
- `DELETE /api/ssl/certificates/:filename` - Delete certificate
- `POST /api/ssl/enable` - Enable HTTPS
- `POST /api/ssl/disable` - Disable HTTPS

## HTTPS Setup

1. **Upload Certificates**
   ```bash
   # Using curl (example)
   curl -X POST http://localhost:3008/api/ssl/upload \
     -F "certificate=@/path/to/cert.pem" \
     -F "privateKey=@/path/to/private-key.pem"
   ```

2. **Enable HTTPS**
   - Set `HTTPS_ENABLED=true` in `.env`
   - Restart the server

3. **Access HTTPS Server**
   - HTTPS will be available on port 3443 (configurable)
   - URL: `https://localhost:3443`

## Project Structure

```
├── server.js              # Main server file
├── package.json           # Dependencies and scripts
├── .env                   # Environment variables
├── .env.example           # Environment template
├── .gitignore            # Git ignore rules
├── README.md             # Project documentation
├── GETTING_STARTED.md    # This file
├── config/               # Configuration files
│   ├── database.js       # MongoDB connection
│   └── ssl.js           # SSL certificate handling
├── routes/               # API route files
│   ├── anime.js         # Anime routes
│   ├── users.js         # User routes
│   ├── episodes.js      # Episode routes
│   └── ssl.js           # SSL management routes
├── middleware/           # Custom middleware
│   └── auth.js          # Authentication middleware
├── models/               # MongoDB models
│   ├── Anime.js         # Anime model
│   ├── User.js          # User model
│   └── Episode.js       # Episode model
├── scripts/              # Utility scripts
│   └── setup.js         # Setup script
├── certs/                # SSL certificates directory
├── uploads/              # File uploads directory
│   ├── avatars/         # User avatars
│   ├── videos/          # Episode videos
│   └── thumbnails/      # Episode thumbnails
└── logs/                 # Log files directory
```

## Environment Variables

| Variable | Description | Default |
|----------|-------------|---------|
| `PORT` | HTTP server port | 3000 |
| `NODE_ENV` | Environment mode | development |
| `MONGODB_URI` | MongoDB connection string | mongodb://localhost:27017/animehost |
| `HTTPS_ENABLED` | Enable HTTPS server | false |
| `HTTPS_PORT` | HTTPS server port | 3443 |
| `SSL_CERT_PATH` | SSL certificate path | ./certs/cert.pem |
| `SSL_KEY_PATH` | SSL private key path | ./certs/private-key.pem |
| `JWT_SECRET` | JWT signing secret | your-super-secret-jwt-key-change-in-production |
| `CORS_ORIGIN` | CORS allowed origins | * |

## Development Tips

1. **Database Models**: The project includes sample MongoDB models for Anime, User, and Episode entities
2. **Authentication**: JWT-based authentication middleware is included
3. **File Uploads**: Multer is configured for handling file uploads
4. **Security**: Helmet middleware is configured for security headers
5. **Error Handling**: Comprehensive error handling and logging
6. **Graceful Shutdown**: Proper cleanup on server shutdown

## Next Steps

1. Implement actual database operations in route handlers
2. Add input validation and sanitization
3. Implement proper authentication and authorization
4. Add rate limiting and request throttling
5. Set up logging and monitoring
6. Add unit and integration tests
7. Configure production deployment settings
