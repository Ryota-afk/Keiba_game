import urllib.request,urllib.parse,time,json,os,hashlib
UA='research-script/1.0'
BASE='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/'
LOG=BASE+'out/fetch_log.txt'
_last=[0.0]
def get(url, cache=True):
  h=hashlib.md5(url.encode()).hexdigest()
  p=BASE+'raw/'+h
  if cache and os.path.exists(p): return open(p,encoding='utf-8',errors='replace').read()
  for attempt in range(8):
    wait=4-(time.time()-_last[0])
    if wait>0: time.sleep(wait)
    _last[0]=time.time()
    req=urllib.request.Request(url,headers={'User-Agent':UA})
    try:
      with urllib.request.urlopen(req,timeout=30) as r: body=r.read().decode('utf-8',errors='replace'); code=r.status
    except urllib.error.HTTPError as e:
      body=e.read().decode('utf-8',errors='replace'); code=e.code
    open(LOG,'a').write(f'{code}\t{url}\n')
    if code==200 and not body.startswith('You are making too many'):
      open(p,'w',encoding='utf-8').write(body); return body
    time.sleep(30*(attempt+1))
  raise RuntimeError('fetch failed '+url)
def wiki_api(params):
  params=dict(params); params.setdefault('format','json'); params.setdefault('formatversion','2')
  return json.loads(get('https://ja.wikipedia.org/w/api.php?'+urllib.parse.urlencode(params)))
