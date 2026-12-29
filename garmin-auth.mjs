// Garmin Personal API may return a bare JWT, a JSON string, or a JSON token DTO.
// Parse failures deliberately omit the response body, which contains credentials.
export function parseTokenResponse(body){
 let value=String(body).trim();
 if(value.startsWith('{')||value.startsWith('"'))try{value=JSON.parse(value)}catch{throw Error('Garmin hat ein unlesbares Zugriffstoken geliefert.');}
 const token=typeof value==='string'?value:value?.access_token||value?.accessToken;
 if(typeof token!=='string'||!token.trim()||/[\s\r\n]/.test(token))throw Error('Garmin hat kein gültiges Zugriffstoken geliefert.');
 const seconds=typeof value==='object'?Number(value.expires_in||value.expiresIn||86400):86400;
 return {token:token.trim(),expiresIn:Number.isFinite(seconds)&&seconds>0?Math.min(seconds,86400):86400};
}
