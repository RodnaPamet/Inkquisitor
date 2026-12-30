'use client';

/**
 * THE PICTURE OF A MODEL (Phase 14.5, D77), drawn by three.js: the one module of the application that names it. It is loaded
 * on demand, behind `AssetViewer.tsx`, and no page's first load holds it (`scripts/check-build.js`).
 *
 * WHAT IT ASKS THE NETWORK FOR is the preview's own files, from this server, by the addresses it is handed. Everything else
 * in the picture is made here by code: the lights, the grey behind it, the squares of one metre, the figure of 1.8 m and the
 * arrow with its word.
 *
 * NOTHING MOVES BY ITSELF: a picture is drawn when something was asked of it and stands still until then, so a wish for
 * less motion is kept without being asked for. TWO MODELS share one eye and one canvas, a half each: a browser gives a page
 * only so many drawing contexts, and this one takes one, and gives it back (`close`).
 */
import {
    AmbientLight, BackSide, BoxGeometry, CanvasTexture, CapsuleGeometry, Color, DirectionalLight, DoubleSide, FrontSide, GridHelper, Group, LoadingManager, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry, PMREMGenerator, Scene, Shape, ShapeGeometry, SphereGeometry, SRGBColorSpace, Texture, Vector2, WebGLRenderer, type BufferGeometry, type Object3D, type Side,
} from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { PreviewBounds } from '@/lib/game/asset/preview-list';
import { awayFor, eyeAt, eyeFor, farthest, FIELD, middleOf, nearer, nearest, placeOf, reachOf, STEP, together, TURN, turned, type Eye, type View } from './views';

const GREY = 0x8a8f98;
const LINES = [0x4b5563, 0x6b7280] as const;
const FIGURE = 0x475569;
const ARROW = 0x111827;
/** Colours no material is likely to have. */
const WRONG_WAY = 0xff00c8;
const WIRE = 0x0b1220;
const BUMPED = 0xff8a00;
/** How tall the figure is, in metres. */
export const FIGURE_METRES = 1.8;
const SQUARES_MAX = 200;

export type Command = { readonly look: View } | { readonly turn: 'left' | 'right' | 'up' | 'down' } | { readonly go: 'nearer' | 'farther' } | { readonly reset: true };
export interface Shows {
    readonly level: number;
    readonly wrongWay: boolean;
    readonly wire: boolean;
    readonly collision: boolean;
}
export interface ModelToDraw {
    /** The address of its `.gltf`; the files it names lie beside it. */
    readonly url: string;
    readonly levels: ReadonlyArray<{ readonly level: number; readonly bounds: PreviewBounds }>;
}
/** This browser gives no drawing context: the figures beside the picture are what there is. */
export class NoDrawing extends Error {}

/** What is made and has to be given back. */
class Kept {
    private readonly all = new Set<{ dispose(): void }>();
    add<T extends { dispose(): void }>(one: T): T {
        this.all.add(one);
        return one;
    }
    /** Everything under it: shapes, materials, and the pictures on them, whose pixels the browser holds until they are closed. */
    under(root: Object3D): void {
        root.traverse((o) => {
            const { geometry, material } = o as { geometry?: BufferGeometry; material?: Material | Material[] };
            if (geometry) this.add(geometry);
            for (const m of material ? [material].flat() : []) {
                this.add(m);
                for (const value of Object.values(m)) if (value instanceof Texture) this.picture(value);
            }
        });
    }
    private picture(of: Texture): void {
        this.add(of);
        const image: unknown = of.image;
        if (typeof ImageBitmap !== 'undefined' && image instanceof ImageBitmap) this.add({ dispose: () => image.close() });
    }
    release(): void {
        for (const one of this.all) one.dispose();
        this.all.clear();
    }
}

interface Part {
    readonly mesh: Mesh;
    readonly material: Material;
    readonly side: Side;
    readonly over: { readonly wrongWay: Mesh; readonly wire: Mesh };
}
interface Stage {
    readonly scene: Scene;
    readonly levels: ReadonlyMap<number, Object3D>;
    readonly collision: Object3D | null;
    readonly parts: readonly Part[];
}

export class ModelPicture {
    private readonly renderer: WebGLRenderer;
    private readonly camera = new PerspectiveCamera(FIELD, 1, 0.01, 100);
    private readonly controls: OrbitControls;
    private readonly kept = new Kept();
    private readonly bounds: PreviewBounds;
    private readonly reach: number;
    private readonly watch: ResizeObserver;
    private stages: Stage[] = [];
    private closed = false;
    private waiting = 0;

    /** Throws `NoDrawing`. `moved`: the author turned it by hand. `lost`: the browser took the picture away. */
    constructor(
        private readonly host: HTMLElement,
        private readonly models: readonly ModelToDraw[],
        private readonly tell: { readonly moved: () => void; readonly lost: () => void },
    ) {
        const canvas = document.createElement('canvas');
        canvas.className = 'block h-full w-full';
        try {
            this.renderer = new WebGLRenderer({ canvas, antialias: true });
        } catch {
            throw new NoDrawing();
        }
        host.append(canvas);
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setScissorTest(true);
        canvas.addEventListener('webglcontextlost', this.onLost);
        this.bounds = together(models.flatMap((m) => m.levels.map((l) => l.bounds)));
        this.reach = reachOf(this.bounds);
        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.minDistance = nearest(this.reach);
        this.controls.maxDistance = farthest(this.reach);
        // A page that is being scrolled is not stopped by the picture: the wheel is its own once it was touched, until the pointer leaves.
        this.controls.enableZoom = false;
        canvas.addEventListener('pointerdown', () => (this.controls.enableZoom = true));
        canvas.addEventListener('pointerleave', () => (this.controls.enableZoom = false));
        this.controls.addEventListener('start', () => this.tell.moved());
        this.controls.addEventListener('change', this.soon);
        this.watch = new ResizeObserver(() => this.fit());
        this.watch.observe(host);
    }

    /** Read the models and draw them. Rejects when one of their files is not there or does not open. */
    async open(front: string, shows: Shows): Promise<void> {
        const loaded = await Promise.all(this.models.map((m) => this.read(m)));
        if (this.closed) return loaded.forEach((root) => this.giveBack(root));
        this.light(loaded.map((root, i) => this.stageFor(root, this.models[i]!, front)));
        this.fit();
        this.look(null);
        this.show(shows);
    }
    private async read(model: ModelToDraw): Promise<Object3D> {
        const manager = new LoadingManager();
        let missing = 0;
        manager.onError = () => void missing++;
        const root = (await new GLTFLoader(manager).loadAsync(model.url)).scene;
        // The loader draws a model without a picture it could not get, and says so nowhere the author looks.
        if (missing === 0) return root;
        this.giveBack(root);
        throw new Error('a file of the preview is missing');
    }
    private giveBack(root: Object3D): void {
        const kept = new Kept();
        kept.under(root);
        kept.release();
    }

    // ─── The scene ─────────────────────────────────────────────────

    /** Light from everywhere for what shines, from one lit room that is drawn once; and the sun, high over the left shoulder. */
    private light(stages: Stage[]): void {
        const maker = new PMREMGenerator(this.renderer);
        const room = new Scene();
        const inside = new Kept();
        const wall = (colour: number, bright: number) => new MeshBasicMaterial({ color: new Color(colour).multiplyScalar(bright), side: BackSide });
        // Its six sides: right, left, above, below, front, back.
        room.add(new Mesh(new BoxGeometry(10, 10, 10), [wall(0xdfe6f0, 0.75), wall(0xdfe6f0, 0.75), wall(0xffffff, 1.3), wall(0x8d8577, 0.5), wall(0xffffff, 0.85), wall(0xcfd6e0, 0.6)]));
        inside.under(room);
        const around = this.kept.add(maker.fromScene(room, 0.05)).texture;
        inside.release();
        maker.dispose();
        for (const { scene } of stages) {
            const sun = new DirectionalLight(0xffffff, 2);
            sun.position.set(3, 6, 5);
            scene.add(sun, new AmbientLight(0xffffff, 0.35));
            scene.environment = around;
            scene.environmentIntensity = 0.9;
        }
        this.stages = stages;
    }

    private stageFor(root: Object3D, model: ModelToDraw, front: string): Stage {
        const scene = new Scene();
        scene.background = new Color(GREY);
        scene.add(root, this.surroundings(together(model.levels.map((l) => l.bounds)), front));
        const collision = root.getObjectByName('collision') ?? null;
        const parts: Part[] = [];
        const [wrongWay, wire, bumped] = [this.kept.add(new MeshBasicMaterial({ color: WRONG_WAY, side: BackSide, polygonOffset: true, polygonOffsetFactor: 2, polygonOffsetUnits: 2 })), this.kept.add(new MeshBasicMaterial({ color: WIRE, wireframe: true })), this.kept.add(new MeshStandardMaterial({ color: BUMPED, transparent: true, opacity: 0.4, depthWrite: false, side: DoubleSide }))];
        const meshes: Mesh[] = [];
        root.traverse((o) => void (o instanceof Mesh && meshes.push(o)));
        for (const mesh of meshes) {
            if (collision && (mesh === collision || mesh.parent === collision)) {
                this.kept.under(mesh);
                mesh.material = bumped;
                continue;
            }
            const material = mesh.material as Material;
            // The wire lies on a surface exactly, so the surface gives way. The back of the far side gives way further still: along
            // an outline the two meet, and a sound model must not look as if it had a wrong edge.
            material.polygonOffset = true;
            material.polygonOffsetFactor = 1;
            material.polygonOffsetUnits = 1;
            const over = { wrongWay: new Mesh(mesh.geometry, wrongWay), wire: new Mesh(mesh.geometry, wire) };
            for (const o of Object.values(over)) o.visible = false;
            mesh.add(over.wrongWay, over.wire);
            parts.push({ mesh, material, side: material.side, over });
        }
        this.kept.under(scene);
        return { scene, collision, parts, levels: new Map(model.levels.flatMap(({ level }) => root.getObjectByName(`level_${level}`) ?? []).map((o) => [Number(o.name.slice('level_'.length)), o])) };
    }

    /** Squares of one metre on the ground, a figure of 1.8 m on the model's right, and an arrow from its front. */
    private surroundings({ low, high }: PreviewBounds, front: string): Object3D {
        const group = new Group();
        const [x, , z] = middleOf({ low, high });
        const wide = Math.max(high[0] - low[0], high[2] - low[2]);
        const squares = Math.min(SQUARES_MAX, Math.max(4, 2 * Math.ceil(wide)));
        const ground = new GridHelper(squares, squares, LINES[0], LINES[1]);
        // On whole metres, so that the origin is on a corner of a square.
        ground.position.set(Math.round(x), 0, Math.round(z));
        const grey = new MeshStandardMaterial({ color: FIGURE, roughness: 0.9 });
        const body = new Mesh(new CapsuleGeometry(0.2, 1.1, 4, 16), grey);
        body.position.y = 0.75;
        const head = new Mesh(new SphereGeometry(0.14, 24, 16), grey);
        head.position.y = FIGURE_METRES - 0.14;
        const figure = new Group().add(body, head);
        figure.position.set(low[0] - Math.max(0.6, wide * 0.1), 0, z);

        const size = Math.min(2, Math.max(0.02, wide * 0.15));
        const dark = new MeshBasicMaterial({ color: ARROW, side: DoubleSide });
        const outline = [[-0.08, 0], [0.08, 0], [0.08, 0.6], [0.22, 0.6], [0, 1], [-0.22, 0.6], [-0.08, 0.6]].map(([a, b]) => new Vector2(a! * size, b! * size));
        const arrow = new Mesh(new ShapeGeometry(new Shape(outline)), dark);
        // A shape is drawn upright: laid on the ground, its up is towards the front.
        arrow.rotation.x = Math.PI / 2;
        const { texture, width } = this.word(front);
        const label = new Mesh(new PlaneGeometry(size * 0.5 * width, size * 0.5), new MeshBasicMaterial({ map: texture, transparent: true, depthWrite: false }));
        label.rotation.x = -Math.PI / 2;
        label.position.z = size * 1.4;
        const way = new Group().add(arrow, label);
        way.position.set(x, 0.002 * size, high[2] + size * 0.2);
        return group.add(ground, figure, way);
    }
    /** A word as a picture of itself, and how many times as wide it is as high. */
    private word(text: string): { texture: Texture; width: number } {
        const canvas = document.createElement('canvas');
        const font = 'bold 48px sans-serif';
        const pen = canvas.getContext('2d');
        if (pen) {
            pen.font = font;
            [canvas.width, canvas.height] = [Math.ceil(pen.measureText(text).width) + 16, 64];
            // A canvas that is given a size forgets what it was told to write with.
            pen.font = font;
            pen.textAlign = 'center';
            pen.textBaseline = 'middle';
            pen.fillStyle = `rgb(${[16, 8, 0].map((by) => (ARROW >> by) & 255).join(' ')})`;
            pen.fillText(text, canvas.width / 2, canvas.height / 2);
        }
        const texture = new CanvasTexture(canvas);
        texture.colorSpace = SRGBColorSpace;
        return { texture, width: canvas.width / canvas.height };
    }

    // ─── What is asked of it ───────────────────────────────────────

    private aspect(): number {
        return Math.max(1, this.host.clientWidth / this.models.length) / Math.max(1, this.host.clientHeight);
    }
    private look(view: View | null): void {
        this.stand(eyeFor(view, awayFor(this.reach, this.aspect())), true);
    }
    /** `home`: look at the middle of the model again, after it was pushed aside. */
    private stand(eye: Eye, home = false): void {
        if (home) this.controls.target.set(...middleOf(this.bounds));
        this.camera.position.set(...placeOf(eye, this.controls.target.toArray()));
        this.controls.update();
        this.draw();
    }
    act(command: Command): void {
        if (this.stages.length === 0) return;
        if ('look' in command) return this.look(command.look);
        if ('reset' in command) return this.look(null);
        const eye = eyeAt(this.camera.position.toArray(), this.controls.target.toArray());
        if ('go' in command) return this.stand(nearer(eye, command.go === 'nearer' ? STEP : 1 / STEP, this.reach));
        const { turn } = command;
        this.stand(turned(eye, turn === 'left' ? TURN : turn === 'right' ? -TURN : 0, turn === 'up' ? TURN : turn === 'down' ? -TURN : 0));
    }
    show({ level, wrongWay, wire, collision }: Shows): void {
        for (const stage of this.stages) {
            // One with fewer levels shows its last.
            const own = [...stage.levels.keys()].sort((a, b) => a - b);
            const chosen = own.filter((n) => n <= level).at(-1) ?? own[0];
            for (const [n, o] of stage.levels) o.visible = n === chosen;
            if (stage.collision) stage.collision.visible = collision;
            for (const { material, side, over } of stage.parts) {
                const now = wrongWay ? FrontSide : side;
                if (material.side !== now) {
                    material.side = now;
                    material.needsUpdate = true;
                }
                over.wrongWay.visible = wrongWay;
                over.wire.visible = wire;
            }
        }
        this.draw();
    }

    // ─── Drawing ───────────────────────────────────────────────────

    private readonly soon = (): void => {
        if (this.closed || this.waiting) return;
        this.waiting = requestAnimationFrame(() => {
            this.waiting = 0;
            this.draw();
        });
    };
    private fit(): void {
        if (this.closed) return;
        this.renderer.setSize(this.host.clientWidth, this.host.clientHeight, false);
        this.camera.aspect = this.aspect();
        this.draw();
    }
    private draw(): void {
        if (this.closed || this.stages.length === 0) return;
        const away = this.camera.position.distanceTo(this.controls.target);
        // The figure, the arrow and the ground are in it as well as the model.
        this.camera.near = away / 100;
        this.camera.far = away + this.reach * 10 + 50;
        this.camera.updateProjectionMatrix();
        const [width, height] = [this.host.clientWidth / this.stages.length, this.host.clientHeight];
        this.stages.forEach(({ scene }, i) => {
            this.renderer.setViewport(i * width, 0, width, height);
            this.renderer.setScissor(i * width, 0, width, height);
            this.renderer.render(scene, this.camera);
        });
    }

    private readonly onLost = (event: Event): void => {
        event.preventDefault();
        if (!this.closed) this.tell.lost();
    };
    /** Give everything back, the drawing context first of all. */
    close(): void {
        if (this.closed) return;
        this.closed = true;
        cancelAnimationFrame(this.waiting);
        this.watch.disconnect();
        this.controls.dispose();
        this.kept.release();
        this.stages = [];
        const { domElement } = this.renderer;
        domElement.removeEventListener('webglcontextlost', this.onLost);
        this.renderer.dispose();
        this.renderer.forceContextLoss();
        domElement.remove();
    }
}
