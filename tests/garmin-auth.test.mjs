import {test} from 'node:test';
import assert from 'node:assert/strict';
import {parseTokenResponse} from '../garmin-auth.mjs';
test('Personal API raw tokens and both JSON response formats are supported',()=>{
 const fake='testHeader.testPayload.testSignature';
 assert.deepEqual(parseTokenResponse(' '+fake+'\n'),{token:fake,expiresIn:86400});
 assert.equal(parseTokenResponse(JSON.stringify(fake)).token,fake);
 assert.deepEqual(parseTokenResponse(JSON.stringify({access_token:fake,expires_in:3600})),{token:fake,expiresIn:3600});
 assert.equal(parseTokenResponse(JSON.stringify({accessToken:fake})).token,fake);
});
test('invalid token replies fail without including credential material',()=>{
 for(const value of ['', '{}', 'not a token', '{"sensitive":"secret-fragment"']){
  assert.throws(()=>parseTokenResponse(value),e=>!e.message.includes('secret-fragment')&&/Garmin/.test(e.message));
 }
});
