"""Validate a Studio score without changing it. Preparation also checks draft fields."""
from pathlib import Path
import json
import re

from .projects import Fault, valid_name, ID

REGISTRY = json.loads((Path(__file__).resolve().parents[1] / 'web/registry.json').read_text(encoding='utf-8'))
NAME_CHARS = r'A-Za-z0-9_\u4e00-\u9fff'
PREDICATE = re.compile(rf'[{NAME_CHARS}]{{1,32}} *(?:==|!=) *[{NAME_CHARS}. -]{{1,64}}')
DRAFT = re.compile(rf'[{NAME_CHARS}. !=-]{{0,300}}')


def require(test, reason='INVALID_FIELDS'):
    if not test:
        raise Fault(422, reason)


def check_expression(text, ready, *, otherwise=False, reason='INVALID_RELATION'):
    # During editing permit a partial comparison, never a script.
    require(isinstance(text, str) and DRAFT.fullmatch(text), reason)
    if ready:
        text = text.strip(' ')
        require(text, 'INCOMPLETE')
        require((otherwise and text == 'else') or PREDICATE.fullmatch(text), reason)


def check_leave(scene, clips):
    leave = scene.get('leave', {})
    require(type(leave) is dict, 'INVALID_LEAVE')
    for key, action in leave.items():
        require(key in clips, 'DANGLING')
        audio = clips[key]['kind'] == 'audio'
        if type(action) is dict:
            require(audio and set(action) == {'action', 'durationMs'} and action['action'] == 'fade'
                    and type(action['durationMs']) is int and 1 <= action['durationMs'] <= 60000,
                    'INVALID_LEAVE')
        else:
            require(action == 'stop' or action == ('continue' if audio else 'hold'), 'INVALID_LEAVE')


def check_cue(n, clips):
    """A timeline marker schedules actions against this scene's existing clips."""
    cue = n['cue']
    relation = n['relation']
    require(n['action'] in ('director', 'event')
            and relation['trigger'] == 'elapsed' and relation['target'] == 'next'
            and relation['seconds'] == round(relation['seconds'], 3), 'INVALID_RELATION')
    require(type(cue) is dict and set(cue) == {'test', 'actions'}
            and type(cue['test']) is str and type(cue['actions']) is list and len(cue['actions']) <= 64,
            'INVALID_RELATION')
    if cue['test']:
        require(n['action'] == 'event', 'INVALID_RELATION')
        check_expression(cue['test'], ready=True)
    targets = set()
    for action in cue['actions']:
        require(type(action) is dict and action.get('op') in ('play', 'stop', 'level', 'fade'),
                'INVALID_RELATION')
        clip_id = action.get('clipId')
        require(type(clip_id) is str and clip_id in clips, 'DANGLING')
        require(clip_id not in targets, 'INVALID_RELATION')
        targets.add(clip_id)
        op = action['op']
        if op in ('level', 'fade'):
            require(clips[clip_id]['kind'] == 'audio', 'INVALID_RELATION')
        if op == 'level':
            require(set(action) == {'op', 'clipId', 'level'} and type(action['level']) in (int, float)
                    and 0 <= action['level'] <= 2, 'INVALID_RELATION')
        elif op == 'fade':
            require(set(action) == {'op', 'clipId', 'ms'} and type(action['ms']) is int
                    and 1 <= action['ms'] <= 60000, 'INVALID_RELATION')
        else:
            require(set(action) == {'op', 'clipId'}, 'INVALID_RELATION')


def score(nodes, refs, *, ready=False, planning=False):
    seen = {}
    owners = {}

    def visit(items, scope, depth, scene=None):
        require(type(items) is list and depth <= 32, 'INVALID_SCORE')
        for n in items:
            require(type(n) is dict and isinstance(n.get('id'), str) and ID.fullmatch(n['id']), 'INVALID_SCORE')
            require(n['id'] not in seen and len(seen) < 5000, 'INVALID_SCORE')
            require(valid_name(n.get('name')), 'INVALID_NAME')
            seen[n['id']] = n
            if scope == 'branch':
                require(n.get('type') == 'arm' and set(n) == {'id', 'type', 'name', 'condition', 'nodes'},
                        'INVALID_SCORE')
                require(isinstance(n['condition'], str) and len(n['condition']) <= 300)
                visit(n['nodes'], 'arm', depth + 1)
            elif n.get('type') == 'branch':
                require(scope != 'scene' and set(n) - {'mode'} == {'id', 'type', 'name', 'arms'}, 'INVALID_SCORE')
                require(type(n['arms']) is list and len(n['arms']) > 0, 'INVALID_SCORE')
                require(n.get('mode', 'manual') in ('manual', 'variable'), 'INVALID_BRANCH')
                visit(n['arms'], 'branch', depth)
                if n.get('mode') == 'variable':
                    for arm in n['arms']:
                        check_expression(arm['condition'], ready, otherwise=arm is n['arms'][-1],
                                         reason='INVALID_BRANCH')
            elif n.get('type') == 'scene':
                require(scope != 'scene' and set(n) - {'tracks', 'leave', 'lobby'} == {'id', 'type', 'name', 'note', 'nodes'},
                        'INVALID_SCORE')
                require(isinstance(n['note'], str) and len(n['note']) <= 2000)
                visit(n['nodes'], 'scene', depth + 1, n['id'])
                require(type(n.get('lobby', False)) is bool, 'INVALID_SCORE')
                if n.get('lobby'):
                    require(not any('interaction' in c for c in n['nodes']), 'LOBBY_CONFLICT')
            elif n.get('type') == 'control':
                if 'cue' in n:
                    require(scope == 'scene' and 'relation' in n and 'interaction' not in n, 'INVALID_RELATION')
                if 'interaction' in n:
                    from .participation import canonical
                    require(n.get('action')=='director','INVALID_INTERACTION')
                    canonical(n['interaction'],refs)
                require(set(n) - {'relation','interaction','cue'} == {'id', 'type', 'name', 'note', 'action'}, 'INVALID_SCORE')
                require(isinstance(n['note'], str) and len(n['note']) <= 2000)
                require(isinstance(n['action'], str) and n['action'] in REGISTRY
                        and REGISTRY[n['action']]['category'] == '流程控制', 'INVALID_SCORE')
                owners[n['id']] = scene
            else:
                raise Fault(422, 'INVALID_SCORE')

    visit(nodes, 'score', 0)
    from .arrangement import validate
    validate(seen, refs)
    clips = {}
    for node in seen.values():
        if node['type'] == 'scene':
            local = {c['id']: c for t in node.get('tracks', []) for c in t['clips']}
            if ready and not planning: require(all(c['assetId'] for c in local.values()), 'MATERIAL_REQUIRED')
            clips[node['id']] = local
            check_leave(node, local)
    cue_starts, control_starts = set(), set()
    for key, owner in owners.items():
        n = seen[key]
        if 'relation' in n:
            check_relation(n, seen, owners, clips.get(owner, {}), ready)
            if 'cue' in n:
                for action in n['cue']['actions']:
                    if action['op'] == 'play':
                        require(action['clipId'] not in cue_starts, 'INVALID_RELATION')
                        cue_starts.add(action['clipId'])
            elif n['relation'].get('effect') == 'play':
                control_starts.add(n['relation']['target'])
        elif ready:
            require(n['action'] not in ('wait', 'jump'), 'INCOMPLETE')
    # Keep legacy play controls compatible while reserving each Cue start for one owner.
    require(cue_starts.isdisjoint(control_starts), 'INVALID_RELATION')
    return seen


def check_relation(n, seen, owners, clips, ready):
    r = n['relation']
    require(type(r) is dict and set(r) - {'effect', 'test'} == {'trigger', 'source', 'seconds', 'condition', 'target'},
            'INVALID_RELATION')
    trigger = r['trigger']
    require(trigger in ('flow', 'manual', 'elapsed', 'sceneStart', 'sceneEnd', 'moduleEnd',
                        'showStart', 'mediaEnd', 'condition', 'failure'), 'INVALID_RELATION')
    source = r['source']
    if trigger in ('sceneStart', 'sceneEnd', 'moduleEnd'):
        expected = 'control' if trigger == 'moduleEnd' else 'scene'
        require(isinstance(source, str) and source != n['id'] and seen.get(source, {}).get('type') == expected,
                'DANGLING')
    elif trigger == 'mediaEnd':
        require(isinstance(source, str) and source in clips, 'DANGLING')
        if ready:
            require(clips[source]['loop'] != 'scene', 'INVALID_RELATION')
    else:
        require(source is None, 'INVALID_RELATION')
    seconds = r['seconds']
    require(type(seconds) in (int, float) and 0 <= seconds <= 86400 and (trigger == 'elapsed' or seconds == 0),
            'INVALID_RELATION')
    condition = r['condition']
    require(isinstance(condition, str) and len(condition) <= 100
            and (not condition or (n['action'] == 'wait' and valid_name(condition))), 'INVALID_RELATION')
    if ready and n['action'] == 'wait':
        require(condition, 'INCOMPLETE')
    if trigger == 'condition':
        check_expression(r.get('test', ''), ready)
    else:
        require('test' not in r, 'INVALID_RELATION')

    target = r['target']
    effect = r.get('effect', 'next' if target == 'next' else 'enter')
    if 'cue' in n:
        require(effect == 'cue', 'INVALID_RELATION')
        check_cue(n, clips)
        return
    require(effect in ('next', 'enter', 'play', 'stopMedia', 'trigger', 'release', 'stopScene', 'end'),
            'INVALID_RELATION')
    require(n['action'] != 'jump' or effect == 'enter', 'INVALID_RELATION')
    require(trigger != 'failure' or effect in ('stopScene', 'end'), 'INVALID_RELATION')
    if ready and trigger == 'failure':
        require(effect == 'end' and n['action'] == 'event', 'INVALID_RELATION')
    if effect in ('next', 'stopScene', 'end'):
        require(target == 'next', 'INVALID_RELATION')
    elif target is None:
        require('effect' in r or n['action'] == 'jump', 'INVALID_RELATION')
        require(not ready, 'INCOMPLETE')
    elif effect == 'enter':
        require(isinstance(target, str) and seen.get(target, {}).get('type') == 'scene', 'DANGLING')
    elif effect in ('play', 'stopMedia'):
        require(isinstance(target, str) and target in clips, 'DANGLING')
    else:
        owner = owners[n['id']]
        require(owner is not None and isinstance(target, str) and target != n['id'] and owners.get(target) == owner,
                'DANGLING')
        if effect == 'release':
            require(seen[target]['action'] == 'wait', 'INVALID_RELATION')
        elif ready:
            require(seen[target].get('relation', {}).get('trigger') == 'manual', 'INVALID_RELATION')
