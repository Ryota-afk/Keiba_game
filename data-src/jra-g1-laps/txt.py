import re,html,sys
def text(path):
    b=open(path,'rb').read()
    try: t=b.decode('utf-8')
    except UnicodeDecodeError: t=b.decode('cp932','replace')
    t=re.sub(r'<script.*?</script>','',t,flags=re.S)
    t=re.sub(r'<!--.*?-->','',t,flags=re.S)
    s=re.sub(r'<[^>]+>','\n',t); s=html.unescape(s)
    lines=[l.strip() for l in s.split('\n')]
    return [l for l in lines if l]
if __name__=='__main__':
    L=text(sys.argv[1]); 
    i=next(k for k,l in enumerate(L) if l=='着順')
    print(' | '.join(L[i-25:i+int(sys.argv[2]) if len(sys.argv)>2 else i+80]))
    j=[k for k,l in enumerate(L) if 'ハロン' in l or 'コーナー' in l or '上り' in l]
    for k in j: print(k, L[k:k+4])
