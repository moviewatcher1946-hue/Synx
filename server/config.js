const e=process.env;
export const cfg={
 port:+e.PORT||3000,
 origin:(e.APP_ORIGIN||`http://localhost:${e.PORT||3000}`).replace(/\/$/,""),
 secret:e.SESSION_SECRET||"",password:e.APP_PASSWORD||"",
 gid:e.GOOGLE_CLIENT_ID||"",gsecret:e.GOOGLE_CLIENT_SECRET||"",
 groq:e.GROQ_API_KEY||"",groqModel:e.GROQ_MODEL||"qwen/qwen3-32b",
 databaseUrl:e.DATABASE_URL||"",
 dataFile:e.DATA_FILE||"./data/accounts.json",
 prod:e.NODE_ENV==="production",
 tokenKey:e.TOKEN_ENCRYPTION_KEY||"",
 contact:e.CONTACT_EMAIL||"recursor13@gmail.com",
 jurisdiction:e.JURISDICTION||"the operator's country of residence",
 siteVerification:e.GOOGLE_SITE_VERIFICATION||"",
};
if(!cfg.secret||!cfg.password)throw new Error("Set SESSION_SECRET and APP_PASSWORD (see .env.example)");
