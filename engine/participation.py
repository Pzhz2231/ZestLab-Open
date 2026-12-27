"""Frozen interaction specifications. Authoring and live rooms share one schema."""
import re
from .projects import Fault

LABELS=dict(comment='实时弹幕',vote='观众投票',words='实时词云',energy='能量挑战',light='全场光海',
            mood='情绪反馈',quiz='答题抢答',draw='随机抽选',qa='留言问答')
TEXT={'comment','words','qa'}
OPTIONS={'vote','quiz','mood','light','draw'}
DEFAULTS=dict(seconds=30,multi=False,correct=0,teams=[],threshold=100,drawFrom='audience',output='互动结果')
VISUAL=dict(theme='night',background='#0c0d10',accent='#335dff',ink='#ffffff',font='sans',layout='left',
            artwork='',transparent=False,enter='rise',exit='fade',reveal='rise',placement='top',speed=12,density=3,
            region='top',breath=True)
def check(test,code='INVALID_INTERACTION',status=422):
    if not test:raise Fault(status,code)
def line(s,maxlen=64):
    return type(s) is str and 0<len(s)<=maxlen and s==s.strip() and not re.search(r'[\x00-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2066-\u2069\ufeff]',s)
def words(seq,limit,width):
    return type(seq) is list and len(seq)<=limit and all(line(s,width) for s in seq) and len(set(seq))==len(seq)
def number(n,low,high):
    return type(n) is int and low<=n<=high
def canonical(raw,refs=None):
    check(type(raw) is dict and set(raw)<=set(DEFAULTS)|{'kind','title','options','visual','liveCounts','optionArt','buzz','autoOpen','stageShares'})
    c={**DEFAULTS,**raw}
    kind=c.get('kind')
    check(type(kind) is str and kind in LABELS and line(c.get('title'),90))
    check(c['kind']=='quiz' or not c['teams'])
    check(number(c['seconds'],0,3600) and type(c['multi']) is bool and number(c['threshold'],1,1000000))
    check(type(c['output']) is str and re.fullmatch(r'[a-zA-Z0-9_\u4e00-\u9fff]{1,32}',c['output']))
    check(c['drawFrom'] in ('audience','roles','teams','custom') and words(c['teams'],12,20))
    opts=c.setdefault('options',[])
    check(words(opts,64 if kind=='draw' else 12,36))
    if kind in ('vote','quiz','mood','light'):check(len(opts)>=2)
    if kind=='draw' and c['drawFrom']!='audience':check(opts)
    check(number(c['correct'],0,max(0,len(opts)-1)))
    check(not c['multi'] or kind=='vote')
    # Optional per-kind fields. Missing on old scores means private voting / normal quiz.
    for flag,owner in [('liveCounts','vote'),('autoOpen','vote'),('buzz','quiz')]:
        if flag in c:check(kind==owner and type(c[flag]) is bool)
    if 'stageShares' in c:
        shares=c['stageShares']
        check(kind=='vote' and type(shares) is list and len(shares)==len(opts)
              and all(number(n,0,100) for n in shares) and sum(shares)==100)
        c['stageShares']=list(shares)
    if 'optionArt' in c:
        art=c['optionArt']
        check(kind=='vote' and type(art) is list and len(art)==len(opts))
        images={x['id'] for x in refs if x.get('kind')=='image'} if refs is not None else None
        check(all(type(key) is str and (not key or images is None or key in images) for key in art),'ASSET_BINDING')
    v=c.get('visual',{})
    check(type(v) is dict and set(v)<=set(VISUAL))
    v=c['visual']={**VISUAL,**v}
    for k in ['background','ink','accent']:check(type(v[k]) is str and re.fullmatch('#[a-fA-F0-9]{6}',v[k]))
    check(v['theme'] in ('night','paper','stage','custom') and v['font'] in ('sans','serif','mono'))
    check(v['layout'] in ('left','center','split') and v['placement'] in ('top','bottom','scroll') and v['region'] in ('top','middle','bottom'))
    check(type(v['transparent']) is bool and type(v['breath']) is bool and number(v['speed'],6,35) and number(v['density'],1,6))
    check(all(v[k] in ('none','fade','rise') for k in ('enter','exit','reveal')))
    a=v['artwork']
    check(type(a) is str and (not a or refs is None or any(x.get('id')==a and x.get('kind')=='image' for x in refs)),'ASSET_BINDING')
    return c
