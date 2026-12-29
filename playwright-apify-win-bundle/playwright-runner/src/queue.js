import { resolveTarget, shortSoftwareTag } from './config/links.js';

const DELAY_MAP = {
    '1-2 minutes': [60, 120],
    '2-4 minutes': [120, 240],
    '3-6 minutes': [180, 360],
    '4-8 minutes': [240, 480],
    '5-10 minutes': [300, 600],
};

function randInt(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
}

function shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

function sampleDelay(choice) {
    const range = DELAY_MAP[choice];
    if (!range) return 0;
    return randInt(range[0], range[1]);
}

function parseBehaviorFlags(behaviourRaw) {
    const low = String(behaviourRaw || 'None').trim().toLowerCase();
    if (low.includes('both')) return { enableScroll: true, enableSurf: true };
    if (low === 'scroll') return { enableScroll: true, enableSurf: false };
    if (low === 'surf') return { enableScroll: false, enableSurf: true };
    return { enableScroll: false, enableSurf: false };
}

function resolveBehavior(actionMode, flags) {
    if (actionMode === 'install') return 'none';
    if (flags.enableScroll && flags.enableSurf) {
        return actionMode === 'click' ? 'scroll' : 'surf';
    }
    if (flags.enableScroll) return 'scroll';
    if (flags.enableSurf) return 'surf';
    return 'none';
}

export function buildTaskQueue(input) {
    const numInstalls = Math.max(0, Number.parseInt(input.numInstalls ?? 0, 10) || 0);
    const numClicks = Math.max(0, Number.parseInt(input.numClicks ?? 0, 10) || 0);
    const numSurfs = Math.max(0, Number.parseInt(input.numSurfs ?? 0, 10) || 0);
    const maxConcurrency = Math.max(1, Math.min(10, Number.parseInt(input.maxConcurrency ?? 1, 10) || 1));

    const tasksTotal = numInstalls + numClicks + numSurfs;
    if (tasksTotal === 0) return [];

    const actionList = [
        ...Array(numInstalls).fill('install'),
        ...Array(numClicks).fill('click'),
        ...Array(numSurfs).fill('surf'),
    ];
    shuffle(actionList);

    // Consecutive same-category delay rule (exact match to YAML):
    // install <-> install uses delayBetweenInstalls
    // click/surf <-> click/surf uses delayBetweenClicks
    // mixed pairs get 0
    const delayClicksChoice = input.delayBetweenClicks || '0 minutes';
    const delayInstallsChoice = input.delayBetweenInstalls || '0 minutes';
    const taskDelays = new Array(tasksTotal).fill(0);
    for (let i = 1; i < tasksTotal; i++) {
        const prev = actionList[i - 1];
        const curr = actionList[i];
        const prevInst = prev === 'install';
        const currInst = curr === 'install';
        const prevClickish = prev === 'click' || prev === 'surf';
        const currClickish = curr === 'click' || curr === 'surf';
        if (prevInst && currInst) {
            taskDelays[i] = sampleDelay(delayInstallsChoice);
        } else if (prevClickish && currClickish) {
            taskDelays[i] = sampleDelay(delayClicksChoice);
        }
    }

    const behaviorFlags = parseBehaviorFlags(input.behaviour);
    const behaviorList = actionList.map((m) => resolveBehavior(m, behaviorFlags));

    // Build shuffled P1-P100 deck for surf tasks
    const surfTotal = behaviorList.filter((b) => b === 'surf').length;
    const profileDeck = [];
    while (profileDeck.length < surfTotal) {
        const block = Array.from({ length: 100 }, (_, i) => i + 1);
        shuffle(block);
        profileDeck.push(...block);
    }

    const target = resolveTarget(input);
    const swTag = shortSoftwareTag(
        String(input.softwareChoice || '04 Opera - Oliver').replace(/^\d+\.?\s*/, '').trim(),
        target.targetSource === 'manualSoftwareUrl' ? target.targetUrl : ''
    );

    return actionList.map((actionMode, i) => {
        const taskIndex = i + 1;
        const postBehavior = behaviorList[i];
        const profileId = postBehavior === 'surf' ? profileDeck.shift() : null;
        const profileTag = profileId ? `P${profileId}` : '';
        const actionCap = actionMode.charAt(0).toUpperCase() + actionMode.slice(1);
        const displayName = `${taskIndex}-PW-${swTag}-${actionCap}`
            + (profileTag ? `-${profileTag}` : '')
            + (postBehavior === 'scroll' ? '-Scroll' : '');

        return {
            taskIndex,
            batchIdx: Math.floor(i / maxConcurrency),
            delaySeconds: taskDelays[i],
            actionMode,
            postBehavior,
            profileTag,
            displayName,
            linkName: target.linkName,
            targetSource: target.targetSource,
            targetUrl: target.targetUrl,
            softwareType: target.softwareType,
            exeFilter: target.exeFilter,
            expectedDest: target.expectedDest,
        };
    });
}
