"""Synthetic, controlled clock. Browser checks use a separate local room."""
import unittest
from uuid import uuid4
from engine.interact import Room
from engine.participation import canonical
from engine.projects import Fault


class Deadline(unittest.TestCase):
    def setUp(self):
        self.now = 100.0
        self.room = Room(canonical(dict(kind='vote', title='选择下一幕',
                         seconds=10, options=['雨','雪'])), 'ballot', clock=lambda: self.now)
        self.keys = [str(uuid4()), str(uuid4())]
        for key in self.keys:
            self.room.join(key,0)
        self.vote = dict(seq=1,value=[0])

    def direct(self,op):
        return self.room.direct(op,None,str(uuid4()))

    def test_ready_does_not_consume_vote_time(self):
        self.now += 12
        self.assertIsNone(self.room.due)
        self.assertEqual(self.room.direct()['ms'],10000)
        with self.assertRaises(Fault):
            self.room.participate(self.keys[0],self.vote)
        self.direct('open')
        self.assertEqual(self.room.due,self.now+10)
        self.assertEqual(self.room.total,0)

    def test_boundary_and_idempotent_replay(self):
        self.direct('open')
        due=self.room.due
        self.now=due-.001
        accepted=self.room.participate(self.keys[0],self.vote)
        self.assertEqual(accepted['seq'],1)
        for offset in (0,.001):
            self.now=due+offset
            with self.assertRaises(Fault) as e:
                self.room.participate(self.keys[1],self.vote)
            self.assertEqual((e.exception.status,e.exception.code),(409,'NOT_OPEN'))
            self.assertEqual(self.room.participate(self.keys[1])['seq'],0)
            self.assertEqual(self.room.participate(self.keys[0],self.vote)['receipt'],accepted['receipt'])
        self.assertEqual((self.room.total,self.room.phase,self.room.result),(1,'closed',''))
        self.direct('publish')
        self.assertEqual(self.room.result,'A')
        self.assertFalse(getattr(self.room,'released',False))

    def test_pause_preserves_remaining_time(self):
        self.direct('open')
        self.now+=4
        self.direct('pause')
        self.now+=12
        self.assertEqual(self.room.direct()['ms'],6000)
        self.direct('resume')
        self.assertEqual(self.room.due,self.now+6)
        self.now+=6
        self.assertEqual(self.room.direct()['phase'],'closed')
        self.assertEqual(self.room.total,0)
        with self.assertRaises(Fault):
            self.direct('publish')
        self.assertFalse(self.room.result)
