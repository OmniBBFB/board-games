import hashlib, http.cookiejar, json, re, urllib.request, urllib.error
from pathlib import Path
root=Path(__file__).resolve().parents[1]
access=json.loads((root/'.local/access.json').read_text());url=access['url'].rstrip('/')
jar=http.cookiejar.CookieJar();opener=urllib.request.build_opener(urllib.request.HTTPCookieProcessor(jar))
def request(path,body=None):
 req=urllib.request.Request(url+path,data=json.dumps(body).encode() if body is not None else None,headers={'Content-Type':'application/json'} if body is not None else {})
 try:
  with opener.open(req,timeout=20) as response:return response.status,response.read(),response.headers,response.url
 except urllib.error.HTTPError as error:return error.code,error.read(),error.headers,error.url
checks={}
status,html,headers,final=request('/')
assert status==200 and '/entry' in final and b'id="entry-code"' in html
assert headers.get('WWW-Authenticate') is None
assert len(re.findall(rb'<input\s',html))==1
checks.update(entryMode='single-code-field',browserAuthPopup=False,entryFields=1)
status,_,headers,_=request('/api/entry',{'code':'incorrect'})
assert status==401 and headers.get('WWW-Authenticate') is None
status,data,headers,_=request('/api/entry',{'code':access['code']})
assert status==200 and 'HttpOnly' in headers.get('Set-Cookie','') and 'Secure' in headers.get('Set-Cookie','')
checks['codeAccepted']=True
status,html,_,_=request('/')
assert status==200 and b'identity-form' in html
assert b'id="choose-acquire"' in html and b'id="choose-survive"' in html
checks['sharedPortal']=True
checks['pageTitle']=re.search(r'<title>(.*?)</title>',html.decode()).group(1)
status,data,_,_=request('/api/me');assert status==401 and json.loads(data).get('code')!='ENTRY_REQUIRED';checks['identityRequired']=True
status,data,_,_=request('/healthz');assert status==200 and json.loads(data)['ok'];checks['databaseHealth']=True
status,data,_,_=request('/app.js');assert status==200;checks['clientSha256']=hashlib.sha256(data).hexdigest();assert checks['clientSha256']==hashlib.sha256((root/'public/app.js').read_bytes()).hexdigest()
checks['assetsMatch']=True
for route,markers in [('/acquire',[b'id="room-mode"',b'id="lobby-mode"',b'id="delete-room-button"']),('/survive',[b'id="island-board"',b'id="zoom-board"',b'/island/app.js'])]:
 status,data,_,_=request(route);assert status==200 and all(marker in data for marker in markers),route
checks['bothGamePages']=True
for remote,local in [('/styles.css','demo/styles.css'),('/live.css','public/live.css'),('/themes/newsprint/theme.css','demo/themes/newsprint/theme.css'),('/island/theme.css','public/island/theme.css'),('/island/geometry.js','public/island/geometry.js'),('/island/app.js','public/island/app.js'),('/island/portal.js','public/island/portal.js')]:
 status,data,_,_=request(remote);assert status==200 and hashlib.sha256(data).hexdigest()==hashlib.sha256((root/local).read_bytes()).hexdigest()
class NoRedirect(urllib.request.HTTPRedirectHandler):
 def redirect_request(self,req,fp,code,msg,headers,newurl):return None
no_redirect=urllib.request.build_opener(NoRedirect())
for origin in ['https://acquire.omnibbfb.top','http://acquire.omnibbfb.top','http://bg.omnibbfb.top']:
 try:no_redirect.open(origin+'/survive?room=VERIFY',timeout=20);raise AssertionError('Missing redirect')
 except urllib.error.HTTPError as error:
  assert error.code==308 and error.headers['Location']=='https://bg.omnibbfb.top/survive?room=VERIFY'
checks['oldDomainRedirectPreservesPathAndQuery']=True
checks['url']=url
(root/'.local/verification.json').write_text(json.dumps(checks,ensure_ascii=False,indent=2)+'\n')
print(json.dumps(checks,ensure_ascii=False,indent=2))
