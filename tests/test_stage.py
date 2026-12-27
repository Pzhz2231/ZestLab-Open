import unittest
from uuid import uuid4
from engine.interact import Room
from engine.participation import canonical
from engine.projects import Fault

def uid():
    return str(uuid4())


def config(**fields):
    return canonical(dict(dict(kind='vote', title='选一条路', options=['甲', '乙', '丙'], seconds=10), **fields))


class Presentation(unittest.TestCase):
    def test_optional_vote_fields_only(self):
        self.assertNotIn('autoOpen', config())
        self.assertNotIn('stageShares', config())
        self.assertEqual(config(stageShares=[0, 100, 0])['stageShares'], [0, 100, 0])
        for value in (None, 1, 0, 'true'):
            self.assertRaises(Fault, config, autoOpen=value)
        for shares in (None, '20,60,20', [10,90], [50,0,49], [50,1,50], [True,99,0],
                       [1.0,99,0], [50,-1,51], [101,-1,0], ['20',30,50], [25]*4):
            self.assertRaises(Fault, config, stageShares=shares)
        for k in ('quiz','light','mood'):
            self.assertRaises(Fault, config, kind=k, autoOpen=False)
            self.assertRaises(Fault, config, kind=k, stageShares=[25,25,50])

    def test_tie_and_empty_require_valid_choice(self):
        for votes in ([], [0,1]):
            with self.subTest(votes=votes):
                now=20
                room=Room(config(autoOpen=True, stageShares=[0,0,100]), 'gate', clock=lambda:now)
                self.assertEqual(room.phase, 'ready')
                room.direct('open', None, uid())
                for i in votes:
                    key=uid()
                    room.join(key, 0)
                    room.participate(key, dict(seq=1,value=[i]))
                now+=10
                self.assertEqual(room.direct()['phase'], 'closed')
                self.assertEqual(room.chosen, '')
                for bad in ('X', 'D', 'b', '甲', 'C ', 'AB', 'else', 'Ｂ', 1, None):
                    self.assertRaises(Fault, room.direct, 'take', bad, uid())
                self.assertRaises(Fault, room.direct, 'publish', None, uid())
                self.assertNotIn('stageShares', room.view('screen'))
                room.direct('take', 'B', uid())
                self.assertNotIn('stageShares', room.view('screen'))
                self.assertEqual(room.direct('publish', None, uid())['result'], 'B')
                self.assertEqual(room.view('screen')['stageShares'], [0,0,100])
                self.assertEqual(room.view('screen')['counts'], [votes.count(i) for i in range(3)])
                room.direct('kill', None, uid())
                self.assertNotIn('stageShares', room.view('screen'))

    def test_manual_legacy_and_maximum_option(self):
        legacy=Room(config(), 'old')
        legacy.direct('take','自定结果',uid())
        self.assertEqual(legacy.direct('publish',None,uid())['result'], '自定结果')
        self.assertNotIn('stageShares', legacy.view('screen'))
        room=Room(config(autoOpen=True,options=list('abcdefghijkl')), 'wide')
        self.assertRaises(Fault, room.direct, 'take', 'M', uid())
        self.assertEqual(room.direct('take','L',uid())['candidate'], 'L')
