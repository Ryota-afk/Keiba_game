import re,json
def infobox(t):
  m=re.search(r'\{\{\s*(騎手|Infobox 騎手|競馬の騎手)\s*\n',t)
  if not m: return None
  # 括弧の対応で終わりを探す
  i=m.start(); depth=0; j=i
  while j<len(t)-1:
    if t[j:j+2]=='{{': depth+=1; j+=2; continue
    if t[j:j+2]=='}}':
      depth-=1; j+=2
      if depth==0: break
      continue
    j+=1
  body=t[m.end():j-2]
  fields={}; cur=None
  # トップレベルの | で区切る
  depth=0; buf=''; parts=[]
  k=0
  while k<len(body):
    if body[k:k+2] in('{{','[['): depth+=1; buf+=body[k:k+2]; k+=2; continue
    if body[k:k+2] in('}}',']]'): depth-=1; buf+=body[k:k+2]; k+=2; continue
    if body[k]=='|' and depth==0: parts.append(buf); buf=''; k+=1; continue
    buf+=body[k]; k+=1
  parts.append(buf)
  for p in parts:
    if '=' in p:
      a,b=p.split('=',1); fields[a.strip()]=b.strip()
  return fields
def years(s):
  return [int(x) for x in re.findall(r'(1[89]\d\d|20\d\d)\s*年',s or '')]
def is_dab(t): return bool(re.search(r'\{\{\s*(Aimai|aimai|曖昧さ回避|人名の曖昧さ回避|Dmbox)',t))
