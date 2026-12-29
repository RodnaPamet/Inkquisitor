/**
 * A BRIDGE RUNS THE COMMANDS IT WAS WRITTEN WITH, AND NOTHING IT IS SENT (Phase 10.1, D80). A bridge runs inside the
 * author's own Blender, Unreal, Unity or Maya, with the author's rights over every file they have, and it takes its work
 * from a file or a socket. So no text that reaches it may become code: every command is a name in a closed table with
 * typed values, and these rules refuse the ways a language turns text into a program, before any bridge exists:
 *
 *   PYTHON  no `eval`, `exec` or `compile`, no `os.system` or `os.popen`, no `shell=True`, no `getoutput`; a process is
 *           started from a list of arguments, never from one string.
 *   C#      no assembly loaded, compiled or emitted at run time; `ProcessStartInfo.ArgumentList`, never `Arguments` or
 *           `UseShellExecute = true`.
 *   C++     no library loaded, no Python line run, no `system` or `popen`; the launchers that take their arguments as one
 *           line are refused, since the tool host starts processes, with an argument list.
 *
 * And `bpy` (with the modules Blender ships beside it) is imported only under `bridges/blender`: importing it makes a
 * file GPL (tests/guards/bridge-folders.test.ts).
 *
 * And no code there names `use_nodes`: every material and world of Blender 5 has its nodes already, the property does
 * nothing, and Blender 6.0 takes it away (14.2).
 *
 * Only bridges/blender holds code yet, so each rule is proved on planted files, beside the ordinary code it must let
 * pass (`re.compile`, a method named `exec`). WHAT THIS GUARD DEFENDS AGAINST (owner decision 14): honest mistakes, the
 * quick `eval` somebody writes to try a thing; never a deliberate author, whom review catches.
 */
import { argumentsAt, lineOf, maskCLike, maskPython, pythonImports, type MaskedSource } from '../helpers/bridge-source';
import { GIT_POPULATION, withPlants, type Population } from '../helpers/population';
import { firstPartyFiles, repoRelative } from '../helpers/repo-files';

const PYTHON = /\.pyw?i?$/i;
const SHARP = /\.cs$/i;
const C_FAMILY = /\.(?:c|cc|cpp|cxx|h|hh|hpp|inl)$/i;

interface Rule {
    readonly refused: string;
    readonly pattern: RegExp;
}

/** What masked code holds that a rule refuses, as `<line>: <what>`. */
const matches = (source: string, code: string, rules: readonly Rule[]): string[] =>
    rules.flatMap(({ refused, pattern }) => [...code.matchAll(pattern)].map((m) => `${lineOf(source, m.index + m[0].search(/\S/))}: ${refused}`));

// ─── Python ─────────────────────────────────────────────────────────

const PYTHON_RULES: readonly Rule[] = [
    // the built-ins by name, called or handed on (`run = eval`): never a method (`re.compile`), a definition or a keyword argument
    { refused: 'text run as code (eval, exec or compile)', pattern: /(?<![\w.])(?<!\bdef\s)(?:eval|exec|compile)\b(?!\s*=[^=])/g },
    { refused: 'text run as code (eval, exec or compile)', pattern: /\b(?:builtins|__builtins__)\s*\.\s*(?:eval|exec|compile)\b/g },
    { refused: 'a shell line (os.system or os.popen)', pattern: /\bos\s*\.\s*(?:system|popen)\b/g },
    { refused: 'a shell line (os.system or os.popen)', pattern: /\bfrom\s+os\s+import\s*(?:\([^)]*|[^\n;]*)\b(?:system|popen)\b/g },
    { refused: 'a shell line (shell=True)', pattern: /[(,]\s*shell\s*=(?!\s*False\b)/g },
    { refused: 'a shell line (getoutput or create_subprocess_shell)', pattern: /\b(?:getoutput|getstatusoutput|create_subprocess_shell)\b/g },
];
const STARTERS = 'run|Popen|call|check_call|check_output';
const STRING_START = /^[rbfutRBFUT]{0,2}["']/;

/** The calls that start a process from a string: `subprocess.run("…")`, or a name every assignment of which in the file is a string. */
function processesFromAString(source: string, { code }: MaskedSource): string[] {
    const modules = ['subprocess', ...[...code.matchAll(/\bimport\s+subprocess\s+as\s+(\w+)/g)].map((m) => m[1])];
    const taken = [...code.matchAll(/\bfrom\s+subprocess\s+import\s+(\([^)]*\)|[^\n;]*)/g)].flatMap((m) =>
        m[1].replace(/[()]/g, ' ').split(',').map((part) => /^\s*(\w+)(?:\s+as\s+(\w+))?\s*$/.exec(part)).filter((n) => n !== null && new RegExp(`^(?:${STARTERS})$`).test(n[1])).map((n) => n![2] ?? n![1]),
    );
    const callees = [`\\b(?:${modules.join('|')})\\s*\\.\\s*(?:${STARTERS})`, ...taken.map((name) => `(?<![\\w.])${name}`)];
    return [...code.matchAll(new RegExp(`(?:${callees.join('|')})\\s*\\(`, 'g'))].flatMap((m) => {
        const args = argumentsAt(code, m.index + m[0].length - 1);
        const command = (args.find((a) => /^args\s*=[^=]/.test(a)) ?? args[0] ?? '').replace(/^args\s*=\s*/, '');
        const assigned = /^\w+$/.test(command) ? [...code.matchAll(new RegExp(`^[ \\t]*${command}[ \\t]*(?::[^=\\n]*)?=[ \\t]*(?!=)(.*)$`, 'gm'))].map((a) => a[1]) : [];
        const isString = STRING_START.test(command) || (assigned.length > 0 && assigned.every((value) => STRING_START.test(value)));
        return isString ? [`${lineOf(source, m.index)}: a process started from a string, not a list of arguments`] : [];
    });
}

// ─── C# and C++ ─────────────────────────────────────────────────────

const SHARP_RULES: readonly Rule[] = [
    { refused: 'an assembly loaded at run time', pattern: /\bAssembly\s*\.\s*(?:Load|LoadFrom|LoadFile|UnsafeLoadFrom|LoadWithPartialName)\s*\(|\bAssemblyLoadContext\b/g },
    { refused: 'code compiled or emitted at run time', pattern: /\b(?:CSharpScript|CSharpCodeProvider|CodeDomProvider|CSharpCompilation|AssemblyBuilder|DynamicMethod)\b|\b(?:Microsoft\s*\.\s*CodeAnalysis|System\s*\.\s*CodeDom|Reflection\s*\.\s*Emit)\b/g },
    { refused: 'a shell line (UseShellExecute)', pattern: /\bUseShellExecute\s*=(?!\s*false\b)/g },
    { refused: 'a process started from one line (Arguments, not ArgumentList)', pattern: /\bArguments\s*\+?=(?!=)/g },
];
/** `Process.Start("tool", "line")` and `new ProcessStartInfo("tool", "line")`: a second argument is one line (or a collection, which is let pass). */
const sharpLaunches = (source: string, code: string): string[] =>
    [...code.matchAll(/\bProcess\s*\.\s*Start\s*\(|\bnew\s+(?:System\s*\.\s*Diagnostics\s*\.\s*)?ProcessStartInfo\s*\(/g)]
        .filter((m) => /^(?:[@$]*"|string\b)|^\w+$|\+/.test(argumentsAt(code, m.index + m[0].length - 1)[1] ?? ''))
        .map((m) => `${lineOf(source, m.index)}: a process started from one line (Arguments, not ArgumentList)`);

const C_RULES: readonly Rule[] = [
    { refused: 'a shell line', pattern: /(?<![\w.:>])(?:std\s*::\s*|::\s*)?(?:system|_wsystem|popen|_popen|_wpopen)\s*\(/g },
    { refused: 'a process started from one line', pattern: /\b(?:WinExec|ShellExecute(?:Ex)?[AW]?|CreateProcess(?:As\w+)?[AW]?|CreateProc|ExecProcess|ExecElevatedProcess)\s*\(/g },
    { refused: 'a library loaded at run time', pattern: /\b(?:dlopen|LoadLibrary(?:Ex)?[AW]?|GetDllHandle|LoadPackagedLibrary)\s*\(/g },
    { refused: 'a Python line run', pattern: /\b(?:ExecPythonCommand(?:Ex)?|ExecutePythonCommand(?:Ex)?|ExecutePythonScript|PyRun_\w+)\s*\(/g },
];

// ─── Over a population ──────────────────────────────────────────────

function typedCommandProblems(p: Population): string[] {
    const bridges = firstPartyFiles({}, p.files).map(repoRelative).filter((f) => f.startsWith('bridges/'));
    return bridges.flatMap((file) => {
        const found = ((): string[] => {
            if (PYTHON.test(file)) {
                const source = p.textOf(file);
                const masked = maskPython(source);
                // the keyword as a dictionary's key (`**{"shell": True}`), whose word the mask blanks
                const spread = [...masked.strings].filter(([at, value]) => value === 'shell' && /^\w{0,2}["'] *["'] *:(?!\s*False\b)/.test(masked.code.slice(at))).map(([at]) => `${lineOf(source, at)}: a shell line (shell=True)`);
                return [...matches(source, masked.code, PYTHON_RULES), ...spread, ...processesFromAString(source, masked)];
            }
            if (!SHARP.test(file) && !C_FAMILY.test(file)) return [];
            const source = p.textOf(file);
            const { code } = maskCLike(source);
            return SHARP.test(file) ? [...matches(source, code, SHARP_RULES), ...sharpLaunches(source, code)] : matches(source, code, C_RULES);
        })();
        return [...new Set(found)].map((line) => `${file}:${line}`);
    });
}

const BLENDER_MODULES = new Set(['bpy', 'bpy_extras', 'bpy_types', 'bmesh', 'mathutils']);

/** Python files outside bridges/blender that import Blender's own modules, tests and tooling included. */
const blenderImportsElsewhere = (p: Population): string[] =>
    p.files
        .filter((f) => PYTHON.test(f) && !f.startsWith('bridges/blender/'))
        .flatMap((f) => pythonImports(p.textOf(f)).filter((i) => i.level === 0 && BLENDER_MODULES.has(i.module.split('.')[0])).map((i) => `${f}:${i.line}: imports ${i.module}, which only bridges/blender may`));

/** Where Blender code still asks for a material's nodes, which Blender 5 always has and Blender 6.0 has no switch for. */
const nodeSwitches = (p: Population): string[] =>
    p.files
        .filter((f) => PYTHON.test(f) && f.startsWith('bridges/blender/'))
        .flatMap((f) => matches(p.textOf(f), maskPython(p.textOf(f)).code, [{ refused: 'use_nodes, which Blender 6.0 removes', pattern: /\buse_nodes\b/g }]).map((line) => `${f}:${line}`));

it('holds over the repository as it stands', () => {
    expect(typedCommandProblems(GIT_POPULATION)).toEqual([]);
    expect(nodeSwitches(GIT_POPULATION)).toEqual([]);
    expect(blenderImportsElsewhere(GIT_POPULATION)).toEqual([]);
});

it('bpy is imported only under bridges/blender', () => {
    const planted = withPlants({
        'bridges/blender/addon.py': 'import bpy\nimport bmesh',
        'bridges/maya/tool.py': 'import os\nimport bpy',
        'bridges/unreal/Content/Python/x.py': 'from bpy.types import Operator',
        'scripts/render.py': 'm = __import__("bpy")',
        'tests/fakes/scene.py': 'if True:\n    from mathutils import Vector  # fake',
        'bridges/unity/notes.py': '# import bpy\ntext = "import bpy"\nimport bpython',
    });
    expect(blenderImportsElsewhere(planted)).toEqual([
        'bridges/maya/tool.py:2: imports bpy, which only bridges/blender may',
        'bridges/unreal/Content/Python/x.py:1: imports bpy.types, which only bridges/blender may',
        'scripts/render.py:1: imports bpy, which only bridges/blender may',
        'tests/fakes/scene.py:2: imports mathutils, which only bridges/blender may',
    ]);
});

it('no Blender code asks for nodes that are always there', () => {
    const planted = withPlants({
        'bridges/blender/runner/ink/grey.py': 'm = bpy.data.materials.new("grey")\nm.use_nodes = True',
        'bridges/blender/runner/ink/fine.py': '# m.use_nodes = True\nm.node_tree.nodes.clear()',
    });
    expect(nodeSwitches(planted)).toEqual(['bridges/blender/runner/ink/grey.py:2: use_nodes, which Blender 6.0 removes']);
});

/** Each line of `lines` planted in a file of its own at `<stem><n><ext>`, and which of them the guard refuses. */
const refusedOf = (ext: string, lines: readonly string[]): Array<[string, boolean]> => {
    const plants = Object.fromEntries(lines.map((line, i) => [`bridges/unity/planted${i}${ext}`, line]));
    const problems = typedCommandProblems(withPlants(plants));
    return lines.map((line, i) => [line, problems.some((p) => p.startsWith(`bridges/unity/planted${i}${ext}:`))]);
};
const all = (lines: readonly string[], refused: boolean): Array<[string, boolean]> => lines.map((line) => [line, refused]);

describe('a bridge’s Python', () => {
    it('is refused each way to run text as code or start a shell line', () => {
        const lines = [
            'eval(message)',
            'exec(open(path).read())',
            'code = compile(text, "job", "exec")',
            'run = eval',
            'import builtins\nbuiltins.exec(text)',
            'import os\nos.system("dir " + path)',
            'from os import path, system',
            'from os import (\n    path,\n    system,\n)',
            'os.popen(cmd)',
            'subprocess.run(cmd, shell=True)',
            'subprocess.Popen(\n    args,\n    shell = flag,\n)',
            'subprocess.run(args, **{"shell": True})',
            'subprocess.getoutput("ls")',
            'await asyncio.create_subprocess_shell(cmd)',
            'subprocess.run(f"tool {path}")',
            'import subprocess as sp\nsp.check_output("tool --version")',
            'from subprocess import run as start\nstart("tool --version")',
            'cmd = f"tool {path}"\nsubprocess.run(cmd, check=True)',
            'subprocess.run(args="tool --version")',
        ];
        expect(refusedOf('.py', lines)).toEqual(all(lines, true));
    });

    it('may compile a pattern, name a method exec, and start a process from a list', () => {
        const lines = [
            'pattern = re.compile(r"^ink_")',
            'dialog.exec()\nmodel.eval()',
            'class Runner:\n    def exec(self):\n        pass',
            'subprocess.run(["tool", path], check=True, shell = False)',
            'args = ["tool", path]\nsubprocess.run(args)',
            'subprocess.run([sys.executable, "-m", "x"])',
            '# eval(message)\ntext = "never eval(x) or os.system(y)"',
            '"""\nos.system("doc")\n"""',
            'execute(job)\nevaluate(job)\nprecompile = 1',
            'print("shell", shell)',
            'os.path.join(a, b)',
        ];
        expect(refusedOf('.py', lines)).toEqual(all(lines, false));
    });
});

describe('a bridge’s C# and C++', () => {
    it('C# is refused an assembly or a script from a string, and a process from one line', () => {
        const lines = [
            'var a = Assembly.Load(bytes);',
            'System.Reflection.Assembly.LoadFrom(path);',
            'var c = new AssemblyLoadContext("x");',
            'await CSharpScript.EvaluateAsync(text);',
            'using Microsoft.CodeAnalysis.CSharp;',
            'using System.Reflection.Emit;',
            'var psi = new ProcessStartInfo("cmd") { UseShellExecute = true };',
            'psi.Arguments = "-x " + path;',
            'var psi = new ProcessStartInfo { FileName = tool, Arguments = $"-x {path}" };',
            'Process.Start("tool", "-x " + path);',
            'var p = new System.Diagnostics.ProcessStartInfo(tool, @"-x ""y""");',
            'Process.Start(tool, line);',
        ];
        expect(refusedOf('.cs', lines)).toEqual(all(lines, true));
    });

    it('C# may start a process from an argument list, and read its own assembly', () => {
        const lines = [
            'var psi = new ProcessStartInfo(tool) { UseShellExecute = false };\npsi.ArgumentList.Add(path);\nProcess.Start(psi);',
            'var v = typeof(Bridge).Assembly.GetName().Version;',
            'if (args.Arguments == null) return;',
            '// Assembly.Load(bytes)\nvar s = "Assembly.Load(bytes)";\nvar t = @"C:\\x\\";',
            'var u = """\nAssembly.Load(bytes)\n""";',
        ];
        expect(refusedOf('.cs', lines)).toEqual(all(lines, false));
    });

    it('C++ is refused a shell line, a library, a Python line and a launcher that takes one line', () => {
        const lines = [
            'system("dir");',
            'std::system(cmd.c_str());',
            'FILE* f = popen(cmd, "r");',
            'ShellExecuteW(nullptr, L"open", path, nullptr, nullptr, 0);',
            'void* h = dlopen("x.so", RTLD_NOW);',
            'FPlatformProcess::GetDllHandle(*Path);',
            'IPythonScriptPlugin::Get()->ExecPythonCommand(*Command);',
            'FPlatformProcess::CreateProc(*Exe, *Params, true, false, false, nullptr, 0, nullptr, nullptr);',
        ];
        expect(refusedOf('.cpp', lines)).toEqual(all(lines, true));
        expect(refusedOf('.h', lines)).toEqual(all(lines, true));
    });

    it('C++ may name a system of its own, load an asset, and mention any of it in a comment or a string', () => {
        const lines = [
            'World->GetSubsystem<USystem>()->system(1);',
            'UObject* A = LoadObject<UStaticMesh>(nullptr, TEXT("/Game/X"));',
            '// system("dir");\nconst char* s = "popen(x)";',
            '/* dlopen("x.so") */ int big = 1\'000\'000; const char* r = R"x(system("a"))x";',
        ];
        expect(refusedOf('.cpp', lines)).toEqual(all(lines, false));
    });
});

describe('the reader', () => {
    it('keeps every offset and line, and the words of each string beside it', () => {
        const python = 'a = f"x{1}" # c\nb = \'\'\'two\nlines\'\'\'\nc = r"\\"\n';
        const masked = maskPython(python);
        expect(masked.code).toHaveLength(python.length);
        expect(masked.code.split('\n')).toHaveLength(python.split('\n').length);
        expect([...masked.strings.values()]).toEqual(['x{1}', 'two\nlines', '\\"']);
        expect(argumentsAt('f(a, [b, c], "x")', 1)).toEqual(['a', '[b, c]', '"x"']);
        expect(pythonImports('import a.b as x, c\nfrom ..d import (\n  e,\n  f as g,\n)\n')).toEqual([
            { module: 'a.b', level: 0, names: [], line: 1 },
            { module: 'c', level: 0, names: [], line: 1 },
            { module: 'd', level: 2, names: ['e', 'f'], line: 2 },
        ]);
    });
});
