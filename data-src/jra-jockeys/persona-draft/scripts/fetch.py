import urllib.request,urllib.parse,time,json,os,hashlib
UA='research-script/1.0'
BASE='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/persona/'
LOG=BASE+'fetch_log.txt'
_last=[0.0]
def _do(req,key,enc,cache):
  p=BASE+'raw/'+hashlib.md5(key.encode()).hexdigest()
  if cache and os.path.exists(p): return open(p,encoding='utf-8').read()
  for attempt in range(8):
    wait=1.6-(time.time()-_last[0])
    if wait>0: time.sleep(wait)
    _last[0]=time.time()
    try:
      with urllib.request.urlopen(req,timeout=30) as r: raw=r.read(); code=r.status
    except urllib.error.HTTPError as e:
      raw=e.read(); code=e.code
    body=raw.decode(enc,errors='replace')
    open(LOG,'a').write(f'{code}\t{key}\n')
    if code==200:
      open(p,'w',encoding='utf-8').write(body); return body
    time.sleep(20*(attempt+1))
  raise RuntimeError('fetch failed '+key)
def get(url,cache=True):
  return _do(urllib.request.Request(url,headers={'User-Agent':UA}),url,'utf-8',cache)
def jra_post(cname,cache=True):
  data=urllib.parse.urlencode({'cname':cname}).encode()
  req=urllib.request.Request('https://www.jra.go.jp/JRADB/accessK.html',data=data,headers={'User-Agent':UA,'Content-Type':'application/x-www-form-urlencoded'})
  return _do(req,'POST accessK '+cname,'cp932',cache)
def wiki_api(params):
  params=dict(params); params.setdefault('format','json'); params.setdefault('formatversion','2')
  return json.loads(get('https://ja.wikipedia.org/w/api.php?'+urllib.parse.urlencode(params)))
