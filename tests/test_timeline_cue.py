"""Synthetic cue and clip fixtures for the public score format."""
from copy import deepcopy
from unittest import TestCase
from uuid import uuid4

from engine.commands import score
from engine.projects import Fault


def uid():
    return str(uuid4())


def marker(seconds, *actions, action='event', test=''):
    return dict(id=uid(), type='control', name='进场', note='', action=action,
                relation=dict(trigger='elapsed', seconds=seconds, source=None, effect='cue',
                              condition='', target='next'),
                cue=dict(test=test, actions=list(actions)))


def scene(*nodes):
    return dict(id=uid(), type='scene', name='序幕', note='', nodes=list(nodes))


class TimelineCue(TestCase):
    def setUp(self):
        self.asset = dict(id=uid(), hash='a'*64, version=1, ms=8000, name='测试音', kind='audio')
        self.clip = dict(id=uid(), assetId=self.asset['id'], kind='audio', name='进场音乐', start=0,
                         length=8000, inMs=0, outMs=8000, gain=100, fadeIn=0, fadeOut=0,
                         loop='scene', hold=False)
        self.cid = self.clip['id']
        self.go = marker(1.001, dict(op='level', clipId=self.cid, level=0.3), action='director')
        self.scene = scene(marker(0, dict(op='play', clipId=self.cid)), self.go,
                           marker(5, dict(op='fade', clipId=self.cid, ms=1000), test='方向 == 左'))
        self.scene['tracks'] = [dict(id=uid(), kind='music', name='音乐', height=80, gain=100,
                                     muted=False, solo=False, clips=[self.clip])]

    def test_one_clip_across_markers_including_go_and_conditional(self):
        before = deepcopy(self.scene)
        for ready in (False, True):
            seen = score([self.scene], [self.asset], ready=ready)
            self.assertEqual(seen[self.go['id']], self.go)
        self.assertEqual(self.scene, before)
        score([scene(marker(0), marker(86400, action='director'))], [], ready=True)
        score([scene(dict(id=uid(), type='control', name='旧指令', note='', action='director'))],
              [], ready=True)

    def test_cue_start_is_exclusive_without_changing_legacy_play_controls(self):
        start = self.scene['nodes'][0]
        again = marker(2, dict(op='play', clipId=self.cid), action='director')
        legacy = dict(id=uid(), type='control', name='旧播放', note='', action='event',
                      relation=dict(trigger='elapsed', seconds=3, source=None, effect='play',
                                    condition='', target=self.cid))
        for ready in (False, True):
            for nodes in ([start, again], [legacy, start], [start, legacy]):
                with self.subTest(ready=ready, nodes=nodes), self.assertRaisesRegex(Fault, 'INVALID_RELATION'):
                    score([dict(self.scene, nodes=nodes)], [self.asset], ready=ready)
            for nodes in ([legacy, dict(legacy, id=uid())], [legacy, self.go]):
                score([dict(self.scene, nodes=nodes)], [self.asset], ready=ready)

    def test_cue_must_be_self_consistent_and_scene_local(self):
        n = self.go
        for item in [dict(n, action='jump'), dict(n, action='wait'), dict(n, interaction={}),
                     dict(n, cue=None), dict(n, cue=dict(test='x == y', actions=[])),
                     dict(n, action='event', cue=dict(test='not a predicate', actions=[])),
                     dict(n, cue=dict(actions=[], test='', extra=True)),
                     {k:v for k,v in n.items() if k != 'cue'},
                     {k:v for k,v in n.items() if k != 'relation'}]:
            with self.subTest(item=item), self.assertRaises(Fault):
                score([dict(self.scene, nodes=[item])], [self.asset])
        for changes in [dict(seconds=1.2345), dict(seconds=True), dict(seconds=86400.01),
                        dict(source=uid()), dict(target=self.cid), dict(effect='next'),
                        dict(trigger='manual', seconds=0), dict(condition='x'), dict(test='x == y')]:
            with self.subTest(changes=changes), self.assertRaises(Fault):
                score([dict(self.scene, nodes=[dict(n, relation=dict(n['relation'], **changes))])],
                      [self.asset])
        with self.assertRaises(Fault):
            score([marker(0)], [])
        with self.assertRaisesRegex(Fault, 'DANGLING'):
            score([self.scene, scene(marker(0, dict(op='play', clipId=self.cid)))], [self.asset])

    def test_parallel_actions_limit_and_distinct_targets(self):
        track = self.scene['tracks'][0]
        clips = [dict(self.clip, id=uid(), loop='none', start=8000*i) for i in range(65)]
        track['clips'] = clips
        actions = [dict(op='stop', clipId=c['id']) for c in clips]
        score([dict(self.scene, nodes=[marker(0, *actions[:64])])], [self.asset])
        with self.assertRaisesRegex(Fault, 'INVALID_RELATION'):
            score([dict(self.scene, nodes=[marker(0, *actions)])], [self.asset])

    def test_action_schema_and_sound_only_operations(self):
        play = dict(op='play', clipId=self.cid)
        level = dict(play, op='level')
        fade = dict(play, op='fade')
        for actions in [[None], [dict(play, op='run')], [play, dict(play, op='stop')],
                        [dict(play, clipId=[])], [dict(play, ms=1)], [level], [fade],
                        [dict(level, level=True)], [dict(level, level=2.01)], [dict(level, level=-1)],
                        [dict(fade, ms=0)], [dict(fade, ms=60001)], [dict(fade, ms=1.2)]]:
            with self.subTest(actions=actions), self.assertRaises(Fault):
                score([dict(self.scene, nodes=[marker(0, *actions)])], [self.asset])
        self.asset['kind'] = self.clip['kind'] = 'video'
        self.scene['tracks'][0]['kind'] = 'visual'
        score([dict(self.scene, nodes=[marker(0, play), marker(3, dict(play, op='stop'))])], [self.asset])
        for action in (dict(level, level=1), dict(fade, ms=500)):
            with self.assertRaisesRegex(Fault, 'INVALID_RELATION'):
                score([dict(self.scene, nodes=[marker(0, action)])], [self.asset])
