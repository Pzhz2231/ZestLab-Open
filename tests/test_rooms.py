import unittest
from uuid import uuid4
from engine.projects import Fault
from engine.participation import canonical
from engine.interact import Room

def uid():return str(uuid4())
def config(k,**kwargs):
    c=dict(kind=k,title='示例互动',options=['一','二'] if k in ['vote','mood','quiz','light'] else [])
    return canonical({**c,**kwargs})
class Rooms(unittest.TestCase):
    def room(self,k='vote',**kwargs):
        self.now=100
        self.r=Room(config(k,**kwargs),'x',clock=lambda:self.now)
        self.who=uid();self.r.join(self.who,0)
        self.cmd('open');return self.r
    def cmd(self,k,x=None):return self.r.direct(k,x,uid())
    def send(self,v,seq=1,user=None):return self.r.participate(user or self.who,dict(seq=seq,value=v))
    def test_lost_host(self):
        r=self.room(seconds=0);r.supervision=15
        self.now+=16
        self.assertRaises(Fault,self.send,[0])
        self.assertEqual(r.direct()['phase'],'paused')
        self.assertEqual(r.total,0)
        self.cmd('resume');self.send([1]);self.assertEqual(r.total,1)
    def test_vote(self):
        r=self.room(multi=True)
        self.assertRaises(Fault,self.send,[0,0])
        self.send([1,0]);self.send([1,0])
        self.assertEqual(r.total,1)
        for v in [r.view('screen'),r.participate(self.who),r.view('audience')]:
            self.assertFalse(set(v)&{'counts','correct','queue','candidate','group','responses','revision','result','ranking'})
        self.assertRaises(Fault,self.send,[0],2)
        self.assertRaises(Fault,self.send,[1])
        self.cmd('pause');self.now+=300;self.assertEqual(r.direct()['ms'],30000)
        self.cmd('resume');self.now+=31;self.assertEqual(r.direct()['phase'],'closed')
        self.assertRaises(Fault,self.cmd,'publish')
        self.cmd('take','B');self.cmd('publish')
        self.assertEqual(r.view('screen')['counts'],[1,1])
        self.assertEqual(r.view('screen')['result'],'B')
        self.cmd('kill');self.assertNotIn('result',r.view('screen'))
    def test_empty_expiry(self):
        r=self.room(seconds=0);self.now+=600
        self.assertEqual(r.view('screen')['phase'],'open')
        self.cmd('end');self.assertRaises(Fault,self.cmd,'publish')
        self.now+=1801;self.assertRaises(Fault,r.direct)
    def test_energy(self):
        r=self.room('energy',threshold=5)
        self.send('start');self.now+=1
        self.send('end',2);self.send('end',2);self.assertEqual(r.total,4)
        self.send('tap',3);self.assertEqual(r.phase,'closed')
        self.assertNotIn('result',r.view('screen'));self.assertEqual(self.cmd('publish')['result'],'达成')
    def test_quiz(self):
        r=self.room('quiz',teams=['红','蓝'],correct=1)
        self.send(0);person=uid();r.join(person,1);self.send(1,1,person)
        self.assertNotIn('correct',r.view('screen'));self.cmd('end');self.cmd('publish')
        self.assertEqual(r.view('screen')['ranking'][0][0],'蓝')
    def test_draw(self):
        for k in ['roles','teams','custom','audience']:
            r=self.room('draw',drawFrom=k,options=['甲','乙'])
            if k=='audience':self.send('join')
            self.cmd('end');self.assertNotIn('result',r.view('screen'))
            self.assertIn(self.cmd('publish')['result'],['席位 1','甲','乙'])
    def test_comment(self):
        for k in ['comment','words','qa']:
            r=self.room(k)
            self.send('不公开');self.assertNotIn('不公开',str(r.view('screen')))
            self.cmd('deny',1);self.assertNotIn('不公开',str(r.view('screen')))
            self.send('回声',2);self.cmd('approve',2);self.assertIn('回声',str(r.view('screen')))
            self.cmd('withdraw',2);self.assertNotIn('回声',str(r.view('screen')))
            self.send('潮汐',3);self.cmd('approve',3);self.cmd('pause');self.cmd('resume')
            if k!='words':self.assertFalse(r.view('screen')['lines'])
    def test_pending_export(self):
        for k in ['comment','qa','words']:
            r=self.room(k)
            self.send('待审甲',1);self.send('待审乙',2)
            self.cmd('approve',1)
            before=self.cmd('read')
            exported=self.cmd('exportPending')
            self.assertEqual(exported['kind'],k)
            self.assertEqual(exported['round'],1)
            self.assertEqual(exported['pending'],[dict(id=2,text='待审乙')])
            after=self.cmd('read')
            self.assertEqual(after['pending'],before['pending'])
            self.assertEqual(after['revision'],before['revision'])
            self.assertNotIn('room',exported)
            self.assertNotIn('grant',exported)
        r=self.room('vote');self.send([0])
        self.assertRaises(Fault,self.cmd,'exportPending')
    def test_light(self):
        r=self.room('light');self.send(1)
        self.cmd('cue',1);self.assertTrue(r.participate(self.who)['lit'])
        self.assertRaises(Fault,self.cmd,'cue',0)
        self.cmd('clear');self.assertFalse(r.participate(self.who)['lit'])
    def test_rate(self):
        self.room('mood')
        for i in range(1,13):self.send(i%2,i)
        with self.assertRaisesRegex(Fault,'RATE_LIMIT'):self.send(1,13)
        self.assertEqual(self.r.total,12)
    def test_invalid(self):
        for v in [dict(kind='other'),dict(visual={'artwork':'http://outside'}),dict(visual={'speed':-3}),dict(visual={'enter':'script'}),dict(visual={'accent':'arbitrary'}),dict(output='a+b'),dict(seconds=0.5)]:
            with self.assertRaises(Fault):canonical({**config('vote'),**v},[])
