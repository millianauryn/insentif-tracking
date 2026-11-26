module.exports = {
  apps: [{
    name: 'incentive-api',
    script: 'index.js',
    instances: 1,
    autorestart: true,
    max_restarts: 10,
    min_uptime: '10s',
    env: {
      NODE_ENV: 'production',
      PORT: '3002',
      COOKIE_SECURE: 'false'
    }
  }]
};