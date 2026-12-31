/** Where the viewer looks from (Phase 14.5), held to places worked out by hand: +Z is a model's front, +X its own left, +Y up. */
import { awayFor, eyeAt, eyeFor, farthest, FIELD, middleOf, nearer, nearest, placeOf, reachOf, STEP, together, TURN, turned, VIEWS, type Point } from '@/components/game/viewer/views';

const MIDDLE: Point = [1, 2, 3];
const near = (got: Point, wanted: Point, digits = 2) => wanted.forEach((n, k) => expect([k, got[k]!.toFixed(digits)]).toEqual([k, (n + 0).toFixed(digits)]));

it.each([
    ['front', [1, 2, 13]],
    ['side', [11, 2, 3]],
    ['back', [1, 2, -7]],
    ['top', [1, 12, 3]],
] as const)('from the %s the eye is ten metres off at %j', (view, wanted) => {
    expect(VIEWS).toContain(view);
    near(placeOf(eyeFor(view, 10), MIDDLE), wanted);
});

it('it opens on the front, from a little to the model’s left and a little above', () => {
    const [x, y, z] = placeOf(eyeFor(null, 10), [0, 0, 0]);
    expect([x > 1, y > 1, z > Math.abs(x) && z > y]).toEqual([true, true, true]);
});

it('a turn takes the near side the way it says', () => {
    // The near side goes left when the eye goes to its own right, which from the front is the model's left (+X).
    expect(placeOf(turned(eyeFor('front', 10), TURN, 0), [0, 0, 0])[0]).toBeGreaterThan(2);
    // And up when the eye goes down.
    expect(placeOf(turned(eyeFor('front', 10), 0, TURN), [0, 0, 0])[1]).toBeLessThan(-2);
    // Twenty-four of them are once round, and it never tips over the top.
    let eye = eyeFor('front', 10);
    for (let i = 0; i < 24; i++) eye = turned(eye, TURN, 0);
    near(placeOf(eye, MIDDLE), [1, 2, 13]);
    for (let i = 0; i < 24; i++) eye = turned(eye, 0, -TURN);
    near(placeOf(eye, MIDDLE), [1, 12, 3]);
});

it('nearer and farther undo each other, and stop before it is inside or gone', () => {
    const eye = eyeFor('front', 10);
    expect(nearer(eye, STEP, 1).away).toBe(8);
    expect(nearer(nearer(eye, STEP, 1), 1 / STEP, 1).away).toBeCloseTo(10);
    let [close, far] = [eye, eye];
    for (let i = 0; i < 100; i++) [close, far] = [nearer(close, STEP, 1), nearer(far, 1 / STEP, 1)];
    expect([close.away, far.away]).toEqual([nearest(1), farthest(1)]);
});

it('an eye that was moved by hand is read back from where it stands', () => {
    for (const eye of [eyeFor(null, 7), eyeFor('side', 2), turned(eyeFor('front', 3), -1, -0.4)]) {
        const back = eyeAt(placeOf(eye, MIDDLE), MIDDLE);
        expect([back.round, back.down, back.away].map((n) => n.toFixed(6))).toEqual([eye.round, eye.down, eye.away].map((n) => n.toFixed(6)));
    }
});

it('all of a model is in the picture, whatever its shape and the picture’s', () => {
    const bounds = together([{ low: [-1, 0, -1], high: [1, 4, 1] }, { low: [0, -1, 0], high: [6, 1, 1] }]);
    expect(bounds).toEqual({ low: [-1, -1, -1], high: [6, 4, 1] });
    expect(middleOf(bounds)).toEqual([2.5, 1.5, 0]);
    const reach = reachOf(bounds);
    expect(reach).toBeCloseTo(Math.hypot(7, 5, 2) / 2);
    for (const aspect of [0.3, 1, 2.7]) {
        // A ball round it touches neither the upper nor the outer edge of what is seen.
        const up = Math.asin(reach / awayFor(reach, aspect));
        expect(up).toBeLessThan((FIELD * Math.PI) / 360);
        expect(Math.tan(up)).toBeLessThan(Math.tan((FIELD * Math.PI) / 360) * aspect);
    }
    expect(reachOf({ low: [1, 1, 1], high: [1, 1, 1] })).toBeGreaterThan(0);
});
