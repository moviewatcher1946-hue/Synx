import express from "express";import compression from "compression";import fs from "node:fs";import path from "node:path";import {fileURLToPath} from "node:url";
import {cfg} from "./config.js";import {authed,login} from "./middleware/auth.js";import {playerCors} from "./middleware/keyAuth.js";
import auth from "./routes/auth.js";import accounts from "./routes/accounts.js";import files from "./routes/files.js";import upload from "./routes/upload.js";import assistant from "./routes/assistant.js";import views from "./routes/views.js";import music from "./routes/music.js";import plays from "./routes/plays.js";import manage from "./routes/manage.js";import artists from "./routes/artists.js";import library from "./routes/library.js";import hiddenItems from "./routes/hidden.js";import playerProxy from "./routes/player.js";
const pub=path.join(path.dirname(fileURLToPath(import.meta.url)),"../public");
const esc=v=>String(v).replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
// Public pages are filled from environment settings once at startup.
const fill=n=>fs.readFileSync(path.join(pub,n),"utf8")
 .replaceAll("{{CONTACT_EMAIL}}",esc(cfg.contact)).replaceAll("{{JURISDICTION}}",esc(cfg.jurisdiction)).replaceAll("{{ORIGIN}}",esc(cfg.origin))
 .replace("{{SITE_VERIFICATION}}",cfg.siteVerification?`<meta name="google-site-verification" content="${esc(cfg.siteVerification)}">`:"");
const PAGE=Object.fromEntries(["home.html","privacy.html","terms.html"].map(n=>[n,fill(n)]));
const app=express();app.disable("x-powered-by");app.set("trust proxy",1);
// Compress text responses (JSON listings, pages, scripts, styles) before they leave the server. Skips server-sent events
// (the assistant's live replies), which must not be buffered, and images and video, which are already compressed.
app.use(compression({filter:(req,res)=>!String(res.getHeader("Content-Type")||"").includes("event-stream")&&compression.filter(req,res)}));
app.use((req,res,next)=>{res.set({
 "Content-Security-Policy":"default-src 'self'; script-src 'self'; style-src 'self' https://fonts.googleapis.com; style-src-attr 'unsafe-inline'; font-src https://fonts.gstatic.com; img-src 'self' data: blob:; frame-src https://drive.google.com blob:; connect-src 'self' https://www.googleapis.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
 "X-Content-Type-Options":"nosniff","Referrer-Policy":"same-origin"});next()});
app.use(express.json({limit:"2mb"})); // playlists are saved as one request, so this must fit every playlist
// Renew the sign-in cookie on every visit, so a regular user never has to sign in again.
app.use((req,res,next)=>{if(authed(req))login(res);next()});
// Song art is a signed link, and the player reads its colours from it, so the browser needs permission to read it
// from any site. The link itself is the protection: it is only valid with its signature.
app.use("/api/music/art",(req,res,next)=>{res.set("Access-Control-Allow-Origin","*");next()});
// The song audio is read by the player's sound effects (stereo widening, immersive sound), which need permission
// to read the audio from the player's site. The link is signed, so this only allows the audio, not the account.
app.use("/api/music/play",(req,res,next)=>{res.set({"Access-Control-Allow-Origin":"*","Access-Control-Expose-Headers":"Content-Length, Content-Range, Accept-Ranges"});next()});
// The player's CORS check runs first for the music routes, so the browser's preflight always gets its headers,
// even before the other /api routers would answer.
app.use("/api/music",playerCors);
// The music routes come first under /api. Covers and songs are requested by the player's images and audio, which
// carry no sign-in cookie, so they must not be stopped by the sign-in checks of the routers that follow.
app.use("/api",music,plays,manage,artists,auth,accounts,files,upload,assistant,views,library,hiddenItems);
// The Spotimix player, served from this same site so one sign-in works for it.
app.use("/player",playerProxy);
// "/" is public: signed-out visitors see the landing page; signed-in users get the dashboard (public/host).
app.get(["/","/index.html"],(req,res)=>authed(req)?res.sendFile(path.join(pub,"host/index.html")):res.type("html").send(PAGE["home.html"])); // dashboard loads straight away; data needs sign-in
// The older main page (public/index.html) stays available at /classic for its extra features (video, assistant, share, trash).
app.get(["/classic","/classic/"],(req,res)=>authed(req)?res.sendFile(path.join(pub,"index.html")):res.redirect("/"));
app.get(["/privacy.html","/terms.html"],(req,res)=>res.type("html").send(PAGE[req.path.slice(1)]));
app.get(["/sw.js","/sw-core.js"],(req,res)=>{res.set("Cache-Control","no-cache");res.sendFile(path.join(pub,req.path.slice(1)))});
// The Synx start screen (public/waking). Preview it here with /waking?preview. For real use, host that folder on an always-on static host.
app.get(["/waking","/waking/"],(req,res)=>{res.set("Cache-Control","no-cache");res.sendFile(path.join(pub,"waking/index.html"))});
// Code and styles must be re-checked on every visit, so a new deploy shows up on reload instead of a cached old copy.
app.use(express.static(pub,{index:false,setHeaders:(res,file)=>{if(/\.(js|css|html)$/.test(file))res.set("Cache-Control","no-cache")}}));
// The start screen asks this from another origin to learn when the server is awake. It only ever returns "ok".
app.get("/healthz",(req,res)=>{res.set("Access-Control-Allow-Origin","*");res.send("ok")});
app.listen(cfg.port,()=>console.log(`Synx on ${cfg.origin}`));
