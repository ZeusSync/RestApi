# Deploy Revinza API di VPS Linux

Butuh Node.js 18+ (`node -v`). Semua perintah di bawah dari folder project.

## 1. Siapkan

```bash
npm install --omit=dev
cp .env.example .env
openssl rand -hex 32        # salin hasilnya jadi API_KEY di .env
nano .env                   # isi API_KEY, sesuaikan PORT
```

## 2a. Jalan dengan PM2 (disarankan)

```bash
npm install -g pm2
pm2 start ecosystem.config.cjs
pm2 save
pm2 startup                 # ikuti perintah yang ditampilkan, supaya nyala lagi setelah reboot
pm2 logs revinza-api
```

## 2b. Atau systemd

Buat `/etc/systemd/system/revinza-api.service` (sesuaikan `User` dan path):

```ini
[Unit]
Description=Revinza API
After=network.target

[Service]
Type=simple
User=www-data
WorkingDirectory=/var/www/revinza-api
ExecStart=/usr/bin/node index.js
Restart=on-failure
Environment=NODE_ENV=production

[Install]
WantedBy=multi-user.target
```

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now revinza-api
sudo systemctl status revinza-api
```

## 3. Reverse proxy Nginx + HTTPS

Arahkan domain (mis. `api.revinzabotz.eu.cc`) ke port API. Di `.env`
set `TRUST_PROXY=1` supaya rate limit membaca IP asli dari proxy.

```nginx
server {
    listen 80;
    server_name api.revinzabotz.eu.cc;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
```

```bash
sudo nginx -t && sudo systemctl reload nginx
sudo certbot --nginx -d api.revinzabotz.eu.cc   # HTTPS gratis Let's Encrypt
```

## 4. Panel Pterodactyl

1. Upload zip project, unarchive di server Node.js.
2. Startup command: `npm install --omit=dev && node index.js`
   (atau install sekali lewat console, lalu startup cukup `node index.js`).
3. Port otomatis dari `SERVER_PORT`. Isi `API_KEY` di Startup variables.
4. Alamat cantik lewat Cloudflare Origin Rule seperti sebelumnya tetap bisa.

## 5. Cek

```bash
curl https://api.revinzabotz.eu.cc/api/v1/health
curl https://api.revinzabotz.eu.cc/api/v1/items -H "x-api-key: <API_KEY>"
```

## Backup data

Data CRUD ada di `data/items.json` — cukup salin file itu untuk backup.
