const f=document.getElementById("f"),err=document.getElementById("err");
f.onsubmit=async e=>{
 e.preventDefault();err.textContent="";
 const r=await fetch("/api/login",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({password:f.password.value,acceptTerms:f.terms.checked})});
 if(r.ok)location.href="/";else err.textContent=(await r.json().catch(()=>({}))).error||"Sign in failed.";
};
