"""Authoring constraints. The catalog is project-scoped and immutable per digest."""
from .projects import ID, valid_name, Fault
import json,re
from pathlib import Path

RULES=json.loads((Path(__file__).resolve().parents[1]/'web/scene/rules.json').read_text(encoding='utf-8'))
DIGEST=re.compile('[a-f0-9]{64}')

def check(ok,code='INVALID_MEDIA'):
    if not ok: raise Fault(422,code)

def number(x,lo,hi):
    return type(x) is int and lo<=x<=hi

def check_assets(refs,seen):
    check(isinstance(refs,list))
    result={}
    for item in refs:
        check(type(item) is dict and set(item)=={'id','name','kind','hash','version','ms'})
        key=item['id']
        check(isinstance(key,str) and ID.fullmatch(key) and key not in seen)
        check(valid_name(item['name']) and item['kind'] in ('audio','image','video'))
        check(isinstance(item['hash'],str) and DIGEST.fullmatch(item['hash']))
        check(number(item['version'],1,2**31) and number(item['ms'],0,86400000))
        check((item['kind']=='image')==(item['ms']==0))
        result[key]=item
        seen.add(key)
    return result

def validate(nodes,refs):
    seen=set(nodes)
    assets=check_assets(refs,seen)
    def register(row,keys):
        check(type(row) is dict and set(row)==set(keys.split()),'INVALID_TRACK')
        key=row['id']
        check(isinstance(key,str) and ID.fullmatch(key) and key not in seen and valid_name(row['name']),'INVALID_TRACK')
        seen.add(key)
    for scene in nodes.values():
        if 'tracks' not in scene: continue
        check(type(scene['tracks']) is list,'INVALID_TRACK')
        for track in scene['tracks']:
            register(track,'id name kind height muted solo gain clips')
            kind=track['kind']
            check(isinstance(kind,str) and kind in RULES['tracks'] and type(track['clips']) is list,'INVALID_TRACK')
            check(number(track['height'],52,160) and number(track['gain'],0,200),'INVALID_TRACK')
            check(type(track['muted']) is bool and type(track['solo']) is bool and not(kind=='visual' and track['solo']),'INVALID_TRACK')
            last=0
            for c in track['clips']:
                pending = type(c) is dict and c.get('assetId') is None
                register(c,'id name kind assetId start inMs outMs length gain fadeIn fadeOut loop hold'+(' need' if pending else ''))
                a=assets.get(c['assetId']) if type(c['assetId']) is str else None
                if pending:
                    need=c['need']
                    check(type(need) is dict and set(need)=={'purpose','spec','adjust'} and
                          all(type(v) is str and 0<len(v.strip())<=400 and chr(0) not in v for v in need.values()), 'INVALID_NEED')
                    check(number(c['outMs'],0,86400000) and (c['kind']!='image' or c['outMs']==0),'INVALID_TIMING')
                    a=dict(kind=c['kind'],ms=c['outMs'])
                check(a and a['kind']==c['kind'] and c['kind'] in RULES['tracks'][kind]['accept'],'ASSET_BINDING')
                check(number(c['start'],0,86400000) and number(c['length'],1,86400000-c['start']),'INVALID_TIMING')
                check(c['start']>=last,'OVERLAP')
                check(number(c['gain'],0,200) and type(c['hold']) is bool and c['loop'] in ('scene','repeat','none'))
                check(number(c['inMs'],0,a['ms']) and number(c['outMs'],0,a['ms']),'INVALID_TIMING')
                span=c['outMs']-c['inMs']
                if a['kind']!='image':
                    check(span>0 and (c['length']==span if c['loop']=='none' else c['length']>=span),'INVALID_TIMING')
                check(number(c['fadeIn'],0,c['length']) and number(c['fadeOut'],0,c['length']-c['fadeIn']),'INVALID_TIMING')
                check(a['kind']=='audio' or (not c['fadeIn'] and not c['fadeOut'] and
                      (c['loop']=='none' or (a['kind']=='video' and not pending and c['loop']=='scene' and not c['hold']))))
                check(not c['hold'] or a['kind']!='audio')
                check(c['loop']!='scene' or not c['fadeOut'],'INVALID_TIMING')
                last=float('inf') if c['loop']=='scene' else c['start']+c['length']
