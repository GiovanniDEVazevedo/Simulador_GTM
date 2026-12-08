// Vercel Function: only this server reads the HttpOnly session cookie.
module.exports=require('../server/learning.cjs').createHandler();
