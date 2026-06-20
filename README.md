# RideHail 🚗

A professional ride-hailing web application with a modern Glassmorphism UI.  
Built with **Node.js + Express** (backend) and **React + Vite** (frontend).

---

## 📁 Project Structure

```
ridehail/
├── server.js        ← Node.js/Express server (API + static serving)
├── package.json     ← Dependencies
├── public/          ← Built React frontend (ready to serve)
│   ├── index.html
│   └── assets/
└── README.md
```

---

## ⚙️ Requirements

| Tool | Version |
|------|---------|
| Node.js | v18 or newer |
| npm | v8 or newer |
| PostgreSQL | v14 or newer |

---

## 🚀 Quick Start (Local)

### 1. Install dependencies
```bash
npm install
```

### 2. Create a PostgreSQL database
```bash
# In psql or any PostgreSQL client:
CREATE DATABASE ridehail;
```

### 3. Set environment variables
Create a `.env` file in the project root (or export them in your terminal):
```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/ridehail
PORT=3000
```

> **Windows:** Use `set DATABASE_URL=...` instead of `export`.

### 4. Start the server
```bash
npm start
```

> The server **auto-creates all database tables** on first run — no migrations needed.

### 5. Open the app
Visit: `http://localhost:3000`

---

## 🌍 Deploying to a VPS / Cloud Server (e.g. DigitalOcean, Linode, AWS EC2)

### Step 1 — Upload files
```bash
# Using SCP:
scp -r ./ridehail user@your-server-ip:/var/www/ridehail

# Or clone from GitHub:
git clone https://github.com/YOUR_USERNAME/ridehail.git /var/www/ridehail
```

### Step 2 — Install Node.js on the server
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
```

### Step 3 — Install dependencies
```bash
cd /var/www/ridehail
npm install --production
```

### Step 4 — Set environment variables
```bash
export DATABASE_URL="postgresql://user:pass@localhost:5432/ridehail"
export PORT=3000
```

### Step 5 — Run with PM2 (keeps the server alive after logout)
```bash
npm install -g pm2
pm2 start server.js --name ridehail
pm2 save
pm2 startup   # Auto-start on reboot
```

### Step 6 — (Optional) Nginx reverse proxy on port 80
```nginx
# /etc/nginx/sites-available/ridehail
server {
    listen 80;
    server_name yourdomain.com;

    location / {
        proxy_pass http://localhost:3000;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
    }
}
```
```bash
sudo ln -s /etc/nginx/sites-available/ridehail /etc/nginx/sites-enabled/
sudo nginx -t && sudo systemctl reload nginx
```

---

## ☁️ Deploying to Railway (easiest cloud option)

1. Push the project to GitHub
2. Go to [railway.app](https://railway.app) → **New Project → Deploy from GitHub**
3. Add a **PostgreSQL** plugin in Railway dashboard
4. Railway auto-sets `DATABASE_URL` — no manual config needed
5. Set `PORT` = `3000` in Environment Variables
6. Deploy — done!

---

## ☁️ Deploying to Render

1. Push to GitHub
2. Go to [render.com](https://render.com) → **New Web Service**
3. Connect your GitHub repo
4. Set:
   - **Build Command:** `npm install`
   - **Start Command:** `node server.js`
5. Add **Environment Variable:** `DATABASE_URL` (from a Render PostgreSQL instance)
6. Click **Create Web Service**

---

## ☁️ Deploying to Heroku

```bash
# Install Heroku CLI, then:
heroku create my-ridehail-app
heroku addons:create heroku-postgresql:essential-0
git push heroku main
heroku open
```

---

## 🔑 Environment Variables Reference

| Variable | Description | Example |
|----------|-------------|---------|
| `DATABASE_URL` | PostgreSQL connection string | `postgresql://user:pass@host:5432/db` |
| `PORT` | Port the server listens on | `3000` |
| `NODE_ENV` | Environment mode | `production` |

---

## 👤 Sample Accounts

After first run, register accounts via the UI. Or use these if you seeded via the Replit version:

| Role | Email | Password |
|------|-------|----------|
| User | alex@example.com | user123 |
| Driver | marcus@ridehail.com | driver123 |
| Driver | priya@ridehail.com | driver123 |
| Driver | james@ridehail.com | driver123 |

---

## 🗺️ App Routes

| URL | Description |
|-----|-------------|
| `/` | Landing page (choose User or Driver) |
| `/user/login` | User login |
| `/user/register` | User registration |
| `/user/dashboard` | Map + ride booking |
| `/driver/login` | Driver login |
| `/driver/register` | Driver registration |
| `/driver/dashboard` | Driver dispatch console |
| `/admin` | Admin overview |
| `/admin/users` | Manage users |
| `/admin/drivers` | Manage drivers |

---

## 🛠️ API Endpoints

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/api/healthz` | Health check |
| POST | `/api/users/register` | Register user |
| POST | `/api/users/login` | Login user |
| POST | `/api/drivers/register` | Register driver |
| POST | `/api/drivers/login` | Login driver |
| PATCH | `/api/drivers/:id/status` | Toggle online/offline |
| GET | `/api/drivers/nearby` | Get nearby drivers |
| POST | `/api/trips/estimate` | Price estimate |
| POST | `/api/trips` | Request a ride |
| PATCH | `/api/trips/:id/status` | Update trip status |
| GET | `/api/admin/users` | List all users |
| GET | `/api/admin/drivers` | List all drivers |

---

## 🏗️ Tech Stack

- **Frontend:** React 19, Vite, Tailwind CSS, Leaflet.js (maps)
- **Backend:** Node.js, Express 4
- **Database:** PostgreSQL (auto-migrated on startup)
- **Auth:** bcryptjs password hashing, localStorage token

---

*Built with RideHail MVP — © 2026*
