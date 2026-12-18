import json,re
s=json.load(open('/tmp/claude-0/-home-user/8710e87f-1c8d-5dd1-beac-9ef7f5207b91/scratchpad/jockeys/out/all_jockeys_stats.json'))
src=open('/home/user/Keiba_game/src/data/derbyPeopleNames.js').read()
blk=src[src.index('export const PARODY_JOCKEY_NAMES'):src.index('export const PARODY_TRAINER_NAMES')]
names=re.findall(r'"([^"]+)":\s*"',blk)
print(len(names))
for n in names:
  v=s.get(n)
  print(n, 'なし' if not v else (v['flatWins'],v['g1Wins'],v['firstWinYear'],v['lastWinYear'],v['firstRideYear'],v['lastRideYear']))
