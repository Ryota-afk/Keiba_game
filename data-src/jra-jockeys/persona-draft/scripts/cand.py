import json,re
P='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/persona/'
allS=json.load(open(P+'sentences.json'))
secre=re.compile(r'人物|特徴|評価|スタイル')
anchor=re.compile(r'騎乗|乗り|レース運び|手綱|追い|逃げ|先行|差し|追込|位置取り|ペース|騎手として|フォーム|競馬をする|競馬ぶり|ハナ|好位|後方|イン|内ラチ|距離|ダート|芝|道悪|重馬場|短距離|長距離|マイル|障害')
char=re.compile(r'得意|名手|定評|スタイル|持ち味|評され|評し|評価|異名|呼ばれ|特徴|代名詞|知られ|称され|名人|上手|うまさ|巧|職人|エキスパート|苦手|騎乗ぶり|信条|モットー|武器|真骨頂|十八番|と評|度胸|慎重|堅実|手堅|強気|積極的な(騎乗|競馬|姿勢)|大胆|思い切り|思い切った騎乗|荒っぽ|荒々し|ラフ|勝負強|ことが多|が多い|が多かった|定着|イメージ|魔術|天才|鬼|職人|ガッツ|怖いもの')
out={}
for k,ss in allS.items():
    sel=[]
    for i,(h,s) in enumerate(ss):
        if anchor.search(s) and (char.search(s) or secre.search(h)):
            sel.append((i,s))
    out[k]=sel
json.dump(out,open(P+'cand.json','w'),ensure_ascii=False)
print(sum(len(v) for v in out.values()), sum(len(s) for v in out.values() for i,s in v), sum(1 for v in out.values() if not v))
