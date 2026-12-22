import re,html
from fetch import get
JP={'札幌','函館','福島','新潟','東京','中山','中京','京都','阪神','小倉','大井','川崎','船橋','浦和','園田','名古屋','笠松','金沢','盛岡','水沢','高知','佐賀','門別','姫路','荒尾','宇都宮','足利','高崎','上山','新潟（地方）','三条','益田','福山','中津','旭川','帯広','北見','岩見沢','紀三井寺','春木','長居'}
def cells(tr):
  parts=re.split(r'<td[^>]*>',tr,flags=re.I)[1:]
  return [re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]+>','',p))).strip() for p in parts]
def parse(href):
  t=get('https://ahonoora.com/'+href)
  info={}
  for m in re.finditer(r'<TD bgcolor=silver>([^<]+)<TD>(.*?)</TR>',t,re.I|re.S):
    info[m.group(1)]=re.sub(r'\s+',' ',html.unescape(re.sub(r'<[^>]+>',' ',m.group(2)))).strip()
  i=t.find('年月日<td>競馬場')
  rows=[];year=None
  if i<0: return info,rows
  seg=t[i:]
  seg=seg[:seg.find('</TABLE>')] if '</TABLE>' in seg else seg
  for tr in re.split(r'<TR[^>]*>',seg,flags=re.I)[1:]:
    c=cells(tr)
    if len(c)<8: continue
    m=re.match(r'(\d{4})\.\s*(\d+)\.\s*(\d+)',c[0]); 
    if m: year=int(m.group(1)); mo,da=int(m.group(2)),int(m.group(3))
    else:
      m=re.match(r'(\d+)\.\s*(\d+)',c[0])
      if not m: continue
      mo,da=int(m.group(1)),int(m.group(2))
    pi=next((i for i in range(4,len(c)) if re.match(r'^(\d+着|取消|除外|中止|失格|競走中止|降着|同着|回避|落馬|着外)',c[i])),None)
    if pi is None: print('NOPOS',href,c); continue
    pos=c[pi]; pm=re.match(r'(\d+)着',pos)
    gr=c[3] if re.match(r'^(G|L|OP|準|Jpn)',c[3]) or c[3]=='' else next((x for x in c[2:5] if re.match(r'^GI{1,3}$',x)),c[3])
    rows.append(dict(date=f'{year:04d}-{mo:02d}-{da:02d}',course=c[1],race=c[2],grade=gr,pos=int(pm.group(1)) if pm else pos,jockey=c[pi+1] if pi+1<len(c) else '',dist=c[9] if len(c)>9 else '',raw=c))
  return info,rows
if __name__=='__main__':
  info,rows=parse('lando.html'); print(info); 
  for r in rows: print(r['date'],r['course'],r['race'],r['grade'],r['pos'])
