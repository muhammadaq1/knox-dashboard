/* Standalone server entry (Render / local / any Node host).
   The Express app itself lives in app.js so it can also run as a
   Vercel serverless function via api/index.js. */
const app = require('./app');
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => console.log('Knox dashboard live on port ' + PORT));
