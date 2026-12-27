"""ZestInteract rooms. Monotonic deadlines, server-owned aggregates and role projections."""
from collections import Counter, deque
from threading import RLock
from time import monotonic
from hashlib import sha256
from secrets import token_urlsafe, choice
from .participation import check, line, TEXT, number
from .projects import encode
import re
import unicodedata

def digest(s):
    check(line(s,100) and len(s)>=20,'SESSION_REQUIRED',403)
    return sha256(s.encode()).digest()

def rate(q,now,limit,seconds):
    while q and q[0]<=now-seconds:q.popleft()
    check(len(q)<limit,'RATE_LIMIT',429)
    q.append(now)

SEAT_LIMIT=5000

def seat_digest(token):
    # join.js generates 24 random bytes, persisted only in the guest browser.
    check(type(token) is str and re.fullmatch(r'[0-9a-fA-F]{48}',token),'SESSION_REQUIRED',403)
    return digest(token)

def admission_number(admission,who,*,newcomers=None):
    # This is a leaf lock. No room or hub calls while allocating a number.
    # /join is already throttled by the hub; /current charges new seats
    # separately so a returning guest can poll without using another seat.
    with admission.seat_lock:
        seats=admission.seats
        if who not in seats:
            check(len(seats)<SEAT_LIMIT,'ROOM_FULL',429)
            if newcomers is not None:rate(newcomers,monotonic(),400,1)
            seats[who]=len(seats)+1
        return seats[who]

# Visibility is transient. Eligibility ends only on explicit withdrawal.
MESSAGES={'comment','qa'}
ELIGIBLE={'shown','offscreen'}
REVIEW_COMMANDS={'approve','deny','withdraw','selectPost'}
REVIEW_PAGE_SIZE=80
def normalized(text):
    return unicodedata.normalize('NFC',text)

class Room:
    def __init__(self,c,node,art=None,clock=monotonic):
        self.c,self.node,self.art,self.clock=c,node,art,clock
        self.lock=RLock()
        self.ticket,self.screen=token_urlsafe(24),token_urlsafe(24)
        self.phase='ready'
        self.revision=self.total=self.serial=0
        self.remaining=c['seconds'] or None
        self.due=None
        self.created=self.seen=clock()
        self.opened=0
        self.actor={}
        self.posts={}
        self.tally=Counter()
        self.entries=[]
        self.result=self.chosen=self.reason=''
        self.selected=0
        self.group=-1
        self.cue=0
        self.ack={}
        self.active=True
        self.manual=False
        self.pending_vote_save=None
        self.sequence=0
        self.had_limit=False
        self.show_counts=c.get('liveCounts',False)
        self.choices=()
        self.claimant=None
        self.epoch=1

    def update(self,phase=None):
        self.revision+=1
        if phase:self.phase=phase

    def tick(self):
        t=self.clock()
        owner=getattr(self,'live_owner',None)
        check(self.active and t-self.seen<1800 and (owner is None or t<owner.lease),'SESSION_CLOSED',410)
        if self.phase=='open' and self.due is not None and t>=self.due:self.finish()
        if self.phase=='open' and t-self.seen>=getattr(self,'supervision',1800):
            self.remaining=max(0,self.due-t) if self.due is not None else None
            self.due=None
            self.clear()
            self.update('paused')
        return t

    def clear(self,reason='withdrawn'):
        if self.c['kind'] in MESSAGES:reason='offscreen'
        for post in self.posts.values():
            if post['status']=='shown':post['status']=reason
        self.group=-1
        self.update()

    def choose_message(self):
        # Keep the historical frequency winner unless the director picked a submission.
        if not self.selected and self.tally:
            top=self.tally.most_common(1)[0][0]
            self.selected=next(p['id'] for p in self.posts.values()
                               if p['status'] in ELIGIBLE and normalized(p['text'])==top)
        self.chosen=normalized(self.posts[self.selected]['text']) if self.selected else ''
        self.reason='' if self.selected else '暂无可选内容'

    def restore_ballot(self, vote):
        self.restored = True
        self.total = vote['seats']
        self.tally = Counter({i:n for i,n in enumerate(vote['counts']) if n})
        self.remaining = 0
        self.manual = vote['decision'] is not None
        if self.manual:
            self.chosen = chr(65+vote['decision'])
            self.reason = '人工接管'
        else:
            self.pick_vote()
        # No presentation or release is replayed on reconnection.
        self.update('closed')

    def pick_vote(self):
        top=self.tally.most_common(2)
        if not top:self.reason='无人参与'
        elif len(top)>1 and top[0][1]==top[1][1]:self.reason='并列，需人工选择'
        else:self.chosen=chr(65+top[0][0])

    def valid_decision(self,value):
        # Automatic rounds drive option-based branches. Legacy manual overrides
        # can still supply free text for an existing score.
        if self.c['kind']!='vote' or not self.c.get('autoOpen'):return True
        return type(value) is str and len(value)==1 and 'A'<=value<chr(65+len(self.c['options']))

    def finish(self):
        self.due=None
        self.remaining=0
        self.chosen=''
        self.clear('shownBefore')
        k=self.c['kind']
        if k=='draw' and self.c['drawFrom']!='audience':
            self.chosen=choice(self.c['options'])
        elif not self.total:self.reason='无人参与'
        elif k in ('vote','mood'):
            self.pick_vote()
        elif k=='draw':self.chosen=choice(self.entries)['name']
        elif k=='quiz':
            self.chosen=chr(65+self.c['correct'])
        elif k=='energy':self.chosen='达成' if self.total>=self.c['threshold'] else '未达成'
        elif k in MESSAGES:self.choose_message()
        elif k in TEXT:
            if self.tally:self.chosen=self.tally.most_common(1)[0][0]
            else:self.reason='尚无审核通过的内容'
        else:self.chosen='完成'
        self.update('closed')
        self.save_frozen_vote('closed')

    def join(self,token,team):
        with self.lock:
            now=self.tick()
            admission=getattr(self,'admission',None)
            numbered=getattr(admission,'seats',None) is not None
            who=seat_digest(token) if numbered else digest(token)
            if who not in self.actor:
                check(self.phase in ('open','ready','paused'),'NOT_OPEN',409)
                check(len(self.actor)<SEAT_LIMIT,'ROOM_FULL',429)
                teams=self.c['teams']
                check(number(team,0,max(len(teams)-1,0)))
                seat=admission_number(admission,who) if numbered else len(self.actor)+1
                self.actor[who]=dict(number=seat,team=team,q=deque(),last=None,seq=0,
                                     repeat=None,hold=None,actions=0)
                self.update()
            return self.view('audience',self.actor[who],now)
    def participate(self,token,input=None):
        with self.lock:
            now=self.tick()
            who=digest(token)
            person=self.actor.get(who)
            check(person,'SESSION_REQUIRED',403)
            if input is not None:
                check(type(input) is dict and set(input)=={'seq','value'} and number(input['seq'],1,100000))
                rate(person['q'],now,12,1)
                stamp=sha256(encode(input)).digest()
                if input['seq']==person['seq']:
                    check(person['repeat']==stamp,'DUPLICATE',409)
                else:
                    check(input['seq']==person['seq']+1,'STALE',409)
                    check(self.phase=='open','NOT_OPEN',409)
                    check(person['actions']<3000 and self.total<200000,'LIMIT',429)
                    receipt=self.receive(person,input['value'],now,who=who,seq=input['seq'])
                    person.update(repeat=stamp,last=receipt,seq=input['seq'],actions=person['actions']+1)
                    self.update()
            return self.view('audience',person,now)

    def vote_state(self, phase, result=''):
        checkpoint=getattr(self,'vote_checkpoint',None)
        if checkpoint is not None:
            decision=ord(result)-65 if len(result)==1 and 'A'<=result<chr(65+len(self.c['options'])) else None
            checkpoint.state(phase,decision,resumable=not result or decision is not None)

    def save_frozen_vote(self, phase):
        try:
            self.vote_state(phase)
        except OSError:
            self.pending_vote_save = phase
        else:
            self.pending_vote_save = None

    def receive(self,p,v,now,*,who=None,seq=None):
        c=self.c;k=c['kind'];opts=c['options']
        rec={'status':'accepted','value':v}
        if c.get('buzz'):
            check(type(v) is dict and type(v.get('epoch')) is int and v['epoch']==self.epoch,'STALE',409)
            if set(v)=={'epoch','claim'} and v['claim'] is True:
                check(self.claimant is None,'BUZZ_TAKEN',409)
                self.claimant=p
                return dict(status='claimed',value=v)
            check(self.claimant is p and not self.entries,'BUZZ_REQUIRED',409)
            check(set(v)=={'epoch','answer'})
            v=v['answer']
            rec.update(value=v,epoch=self.epoch)
        elif k in ('vote','quiz','draw','light'):check(not p['seq'],'DUPLICATE',409)
        if k=='vote':
            check(type(v) is list and 1<=len(v)<=(len(opts) if c['multi'] else 1) and all(number(i,0,len(opts)-1) for i in v) and len(set(v))==len(v))
            checkpoint=getattr(self,'vote_checkpoint',None)
            if checkpoint is not None:rec['proof']=checkpoint.accept(who,seq,v)
            self.tally.update(v)
        elif k in ('mood','light','quiz'):
            check(number(v,0,len(opts)-1))
            self.tally[v]+=1
            if k=='quiz':
                score=1000+max(0,500-len(self.entries)) if v==c['correct'] else 0
                p['score']=score
                self.entries.append(dict(name='席位 '+str(p['number']),team=p['team'],score=score))
        elif k=='draw':
            check(v=='join' and c['drawFrom']=='audience')
            self.entries.append(dict(name='席位 '+str(p['number'])))
        elif k=='energy':
            check(v in ('tap','start','end'))
            if v=='start':
                p['hold']=(self.opened,now)
                return dict(value=v,status='holding')
            if v=='end':
                check(p['hold'] and p['hold'][0]==self.opened,'STALE',409)
                self.total+=min(9,int((now-p['hold'][1])*3))
            p['hold']=None
        elif k in TEXT:
            check(line(v,16 if k=='words' else 96) and len(self.posts)<2500 and p['actions']<24)
            self.serial+=1
            self.posts[self.serial]=dict(id=self.serial,text=v,status='pending')
            rec.update(id=self.serial,status='pending')
        else:check(False)
        self.total+=1
        if k=='energy' and self.total>=c['threshold']:
            self.finish()
        return rec

    def moderate(self,cmd,arg,now):
        check(type(arg) is int and arg in self.posts)
        post=self.posts[arg]
        if cmd=='withdraw':
            check(post['status']=='shown' or self.c['kind'] in MESSAGES and post['status']=='offscreen','STALE',409)
            post['status']='withdrawn'
        else:
            check(post['status']=='pending','STALE',409)
            if cmd=='deny':post['status']='denied'
            else:
                k=self.c['kind']
                if k!='words':
                    live=[p for p in self.posts.values() if p['status']=='shown']
                    check(len(live)<(1 if k=='qa' else self.c['visual']['density']),'DISPLAY_FULL',409)
                    used={p['slot'] for p in live}
                    post['slot']=next(i for i in range(6) if i not in used)
                post.update(status='shown',at=now)
                self.tally[unicodedata.normalize('NFC',post['text'])]+=1
        if cmd=='withdraw':
            key=unicodedata.normalize('NFC',post['text'])
            self.tally[key]-=1
            if not self.tally[key]:del self.tally[key]

    def direct(self,cmd='read',arg=None,request=None):
        with self.lock:
            t=self.tick()
            if cmd=='exportPending':
                # Director-triggered local export of pending text only. No state,
                # acknowledgement, recovery or release effect; never persisted.
                check(self.c['kind'] in TEXT,'NO_PENDING',400)
                return dict(kind=self.c['kind'],title=self.c['title'],
                            round=getattr(getattr(self,'admission',None),'ordinal',1),phase=self.phase,
                            pending=[dict(id=p['id'],text=p['text']) for p in self.posts.values() if p['status']=='pending'])
            self.seen=t
            if cmd=='read':
                return self.view('desk',None,t,page=arg if number(arg,0,2499) else 0)
            check(line(request,80))
            stamp=sha256(encode([cmd,arg])).digest()
            # Anchor the reply to the reviewed post, not to shared room state.
            # Other directors and background heartbeats read their own pages.
            anchor=arg if cmd in REVIEW_COMMANDS and type(arg) is int else None
            if request in self.ack:
                check(stamp==self.ack[request],'DUPLICATE',409)
            pending = self.pending_vote_save
            if pending and (cmd, pending) in (('end','closed'), ('kill','killed')):
                self.save_frozen_vote(pending)
                self.ack[request]=stamp
                self.update()
                return self.view('desk',None,t)
            if request in self.ack:
                return self.view('desk',None,t,anchor=anchor)
            check(len(self.ack)<20000 or cmd=='kill','LIMIT',429)
            current=self.phase
            message=self.c['kind'] in MESSAGES
            # A frozen tally is not a review decision. Serialize with guest submissions.
            if cmd in ('publish','take'):
                check(not pending,'VOTE_SAVE_PENDING',409)
                check(not any(p['status']=='pending' for p in self.posts.values()),'PENDING_REVIEW',409)
            if cmd=='kill':
                for post in self.posts.values():
                    if post['status']=='pending':post['status']='denied'
                self.selected=0
                self.clear();self.chosen=self.result='';self.remaining=self.due=None
                self.update('killed')
                self.save_frozen_vote('killed')
            elif cmd=='take':
                check(current in ('open','ready','closed','paused','killed') and line(arg,64))
                check(self.valid_decision(arg),'NO_DECISION',409)
                if message:
                    # The text field is a fallback, not a way to restore a rejected post.
                    matches=[p for p in self.posts.values() if normalized(p['text'])==normalized(arg)]
                    selected=next((p['id'] for p in matches if p['status'] in ELIGIBLE),0)
                    check(not matches or selected,'INELIGIBLE_POST',409)
                    self.selected=selected
                self.vote_state('closed',arg)
                self.clear();self.manual=True;self.chosen=arg
                self.reason='人工接管';self.remaining=self.due=None
                self.update('closed')
            elif cmd in ('open','resume'):
                check(current==('ready' if cmd=='open' else 'paused'),'NOT_OPEN',409)
                self.opened+=1
                self.due=t+self.remaining if self.remaining else None
                self.update('open')
            elif cmd=='pause':
                check(current=='open','NOT_OPEN',409)
                self.remaining=self.due-t if self.due else None
                self.due=None
                self.clear();self.update('paused')
            elif cmd=='end':
                check(current in ('open','paused'),'NOT_OPEN',409);self.finish()
            elif message and cmd in ('withdraw','selectPost'):
                check(current in ('open','paused','closed') and not self.manual,'NOT_OPEN',409)
                check(type(arg) is int and arg in self.posts and self.posts[arg]['status'] in ELIGIBLE,'STALE',409)
                if cmd=='selectPost':
                    self.selected=arg
                else:
                    self.moderate(cmd,arg,t)
                    if self.selected==arg:self.selected=0
                if current=='closed':self.choose_message()
                self.update()
            elif cmd=='deny' and (current=='closed' or message and current=='paused'):
                self.moderate(cmd,arg,t)
                self.update()
            elif cmd=='publish':
                check(current=='closed' and self.chosen and self.valid_decision(self.chosen),'NO_DECISION',409)
                if message and arg is not None:
                    check(type(arg) is int and arg==self.selected,'STALE',409)
                # A newer director decision must not be published by a button
                # showing an older result. Legacy desks still send no value.
                if self.c['kind']=='vote' and type(arg) is str:
                    check(arg==self.chosen,'STALE',409)
                self.vote_state('published',self.chosen if self.manual else '')
                self.result=self.chosen;self.update('published')
            else:
                check(current=='open','NOT_OPEN',409)
                if cmd=='totals':
                    check(self.c.get('liveCounts') and type(arg) is int and arg in (0,1),'FORBIDDEN',403)
                    self.show_counts=bool(arg)
                elif cmd=='rearm':
                    check(self.c.get('buzz') and self.claimant and not self.entries and type(arg) is int and arg==self.epoch,'STALE',409)
                    self.claimant['last']=None
                    self.claimant=None
                    self.epoch+=1
                elif cmd=='clear':
                    self.clear()
                    if self.c['kind']=='words':self.tally.clear()
                elif cmd in ('approve','deny','withdraw'):self.moderate(cmd,arg,t)
                elif cmd=='cue':
                    check(self.c['kind']=='light' and number(arg,-1,len(self.c['options'])-1))
                    check(not self.cue or t-self.cue>=2,'RATE_LIMIT',429)
                    self.group=arg;self.cue=t
                else:check(False)
                self.update()
            self.ack[request]=stamp
            return self.view('desk',None,t,anchor=anchor)

    def view(self,role,person=None,t=None,*,page=0,anchor=None):
        if t is None:t=self.tick()
        c=self.c;k=c['kind'];staff=role=='desk';stage=role=='screen'
        if k in ('comment','qa'):
            for p in self.posts.values():
                if p['status']=='shown' and t-p['at']>=c['visual']['speed']:p['status']='offscreen';self.update()
        left=self.due-t if self.due else self.remaining
        public=dict(kind=k,title=c['title'],options=c['options'] if k!='draw' else [],teams=c['teams'],multi=c['multi'],
                    drawFrom=c['drawFrom'],threshold=c['threshold'],phase=self.phase,revision=self.revision,
                    ms=round(max(0,left)*1000) if left is not None else None)
        if getattr(self,'restored',False):public['restored']=True
        if getattr(self,'reopened',False):public['reopened']=True
        if not staff:public.pop('revision') # no audience activity side channel
        if person:
            rec=person['last']
            if rec and 'id' in rec:rec={**rec,'status':self.posts[rec['id']]['status']}
            if rec and k in MESSAGES and self.phase=='published':
                if rec['id']==self.selected:rec['status']='selected'
                elif rec['status'] in ELIGIBLE:rec['status']='notSelected'
                if self.selected and rec['id']!=self.selected and normalized(rec['value'])==normalized(self.result):
                    rec['sameText']=True
            public.update(number=person['number'],team=person['team'],seq=person['seq'],receipt=rec)
        if k=='vote':
            if staff and c.get('liveCounts'):public['showCounts']=self.show_counts
            if self.phase=='open' and self.show_counts:
                public['counts']=[self.tally[i] for i in range(len(c['options']))]
            if self.phase in ('open','published') and any(self.choices):
                public['illustrated']=[bool(x) for x in self.choices]
        if c.get('buzz') and self.phase in ('open','paused','closed'):
            public['buzz']=dict(epoch=self.epoch,mine=person is not None and person is self.claimant,
                                state='answered' if self.entries else 'held' if self.claimant else 'available')
            if staff and self.claimant:public['buzz']['seat']=self.claimant['number']
        if k=='light' and self.phase=='open':
            public['lit']=self.group>=0 and (stage or bool(person and person['last'] and person['last']['value']==self.group))
            public['breath']=c['visual']['breath'];public['color']=c['visual']['accent']
        if k=='energy':public['progress']=self.total
        if k=='mood' and self.phase=='open':public['counts']=[self.tally[i] for i in range(len(c['options']))]
        if staff or stage:
            visual={**c['visual']};visual['artwork']=bool(self.art)
            public.update(visual=visual,lines=[dict(id=p['id'],text=p['text'],slot=p.get('slot',0),age=round((t-p['at'])*1000)) for p in self.posts.values() if p['status']=='shown'] if self.phase=='open' and k!='words' else [])
            if k=='words' and self.phase in ('open','closed','published'):public['words']=self.tally.most_common(48)
            if k=='light' and self.phase=='open':public['group']=self.group
        if staff:
            # Director reads only. Publishing a result does not imply a permit.
            if self.pending_vote_save:
                public['voteSavePending'] = True
            public['released']=bool(getattr(self,'released',False))
            public.update(round=getattr(getattr(self,'admission',None),'ordinal',1),pending=sum(p['status']=='pending' for p in self.posts.values()),connected=len(self.actor),responses=self.total,
                          counts=[self.tally[i] for i in range(len(c['options']))],candidate=self.chosen,reason=self.reason,manual=self.manual,group=self.group)
            rows=[p for p in self.posts.values() if p['status']=='pending' or
                  k in MESSAGES and p['status'] in ELIGIBLE]
            if k in MESSAGES:
                # IDs increase in insertion order. If the action removed the
                # row, its successor occupies the same slot, or we clamp back.
                if anchor is not None:
                    page=sum(p['id']<anchor for p in rows)//REVIEW_PAGE_SIZE
                page=min(page,max(0,(len(rows)-1)//REVIEW_PAGE_SIZE))
                first=next((i//REVIEW_PAGE_SIZE for i,p in enumerate(rows) if p['status']=='pending'),None)
                public.update(selectedPost=self.selected,page=page,queueSize=len(rows),firstPendingPage=first)
            else:page=0
            public['queue']=[dict(id=p['id'],text=p['text'],status=p['status'])
                             for p in rows[REVIEW_PAGE_SIZE*page:REVIEW_PAGE_SIZE*(page+1)]]
        if self.phase=='published':
            public.update(result=self.result,manual=self.manual)
            if k in ('vote','mood','quiz'):public['counts']=[self.tally[i] for i in range(len(c['options']))]
            if stage and k=='vote' and 'stageShares' in c:
                public['stageShares']=list(c['stageShares'])
            if k=='quiz':
                public['correct']=c['correct']
                if person and 'score' in person:public['score']=person['score']
                if c['teams']:
                    scores=Counter()
                    for e in self.entries:scores[c['teams'][e['team']]]+=e['score']
                    public['ranking']=scores.most_common()
                else:public['ranking']=[(e['name'],e['score']) for e in sorted(self.entries,key=lambda e:-e['score'])[:15]]
        return public
