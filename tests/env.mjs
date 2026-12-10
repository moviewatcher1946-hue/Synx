// Test-only settings. Imported first so the server config sees them before it loads.
Object.assign(process.env, {SESSION_SECRET:"s",APP_PASSWORD:"p",DATA_FILE:"/tmp/synx-test-data.json",TOKEN_ENCRYPTION_KEY:"k1",GOOGLE_CLIENT_ID:"x",GOOGLE_CLIENT_SECRET:"y",GROQ_API_KEY:"g"});
