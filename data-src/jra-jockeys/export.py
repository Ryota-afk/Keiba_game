import json,csv
O='/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/'
rows=json.load(open(O+'jockeys_graded_winners.json'))
with open(O+'jockeys_graded_winners.csv','w',newline='',encoding='utf-8') as f:
  w=csv.writer(f)
  w.writerow(['騎手（正規の名前）','表記ゆれの元（データ上の表記:騎乗数）','区分','重賞勝ち数（平地）','重賞騎乗数（平地）','G1（1983年まではG1扱いの大レース）勝ち数',
              '重賞の最初の勝ち','重賞の最後の勝ち','データ上の最初の騎乗','データ上の最後の騎乗','JRAデビュー年','JRA引退年','引退の日付','現役','障害重賞の勝ち（参考）','アラブ重賞の勝ち（参考）',
              'JRA公式の初免許年','Wikipediaの初免許年','Wikipedia記事','出典URL','注記'])
  for r in rows:
    w.writerow([r['name'],' / '.join(f'{k}:{v}' for k,v in r['rawNames'].items()),r['category'],r['flatWins'],r['flatRides'],r['g1Wins'],
      r['firstWinYear'],r['lastWinYear'],r['firstRideYearInData'],r['lastRideYearInData'],r['jraDebut'] or '',r['jraRetire'] or '',r.get('jraRetireDate') or '',
      r['retireNote'] or '',r['jumpWins'],r['arabWins'],(r.get('jraProfile') or {}).get('firstLicense') or '',r['wikiDebut'] or '',r['wikiTitle'] or '',' '.join(r['sources']),' / '.join(r['notes'])])
with open(O+'jockeys_graded_by_year.csv','w',newline='',encoding='utf-8') as f:
  w=csv.writer(f); w.writerow(['騎手','年','重賞騎乗数（平地）','重賞勝ち数（平地）','G1騎乗数','G1勝ち数','G2勝ち数'])
  for r in rows:
    for y,s in r['byYear'].items(): w.writerow([r['name'],y,s['rides'],s['wins'],s['g1Rides'],s['g1Wins'],s['g2Wins']])
print(len(rows))
