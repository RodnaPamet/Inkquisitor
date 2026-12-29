/**
 * WHAT THE SYSTEM ANSWERS, READ (Phase 13.4): the registry as it is printed, who signed a program, the words a found
 * program is stored in. All of it is untrusted text.
 */
import { TOOLS } from '@/lib/tools/contract';
import { commandProgram, keyName, parseRegistry } from '@/lib/tools/discovery/registry';
import { maySignedStart, organisationOf, readAuthenticode, readCodesign, type Signature } from '@/lib/tools/discovery/signature';
import { cleanVersion, MAKERS_PAGE, programOfChoice } from '@/lib/tools/found-vocabulary';
import { fixture } from '../../../helpers/made-up-machine';

describe('the registry', () => {
    it('a value with spaces, accents and Japanese in it comes back whole; the unnamed one is known in any language', () => {
        const [blender, , empty] = parseRegistry(fixture('reg-uninstall.txt').split('\n').join('\r\n'));
        expect(keyName(blender)).toBe('{1111AAAA-0000-0000-0000-000000000001}');
        expect(Object.fromEntries(blender.values)).toEqual({ displayname: 'Blender', displayversion: '4.5.1', publisher: 'Blender Foundation', installlocation: 'D:\\Programme für Spiele\\制作 ツール\\Blender 4.5\\', nomodify: '0x1' });
        expect(empty.values.get('displayname')).toBe('');
        expect(parseRegistry(fixture('reg-blend.txt'))[0].values.get('')).toBe('blendfile');
    });

    it('text that is none of it gives nothing', () => {
        expect(parseRegistry('ERROR: The system was unable to find the specified registry key or value.\n    A    REG_SZ    B\n')).toEqual([]);
    });

    it('the program of a command, quoted or not', () => {
        expect(commandProgram('"C:\\Program Files\\B\\blender-launcher.exe" "%1"')).toBe('C:\\Program Files\\B\\blender-launcher.exe');
        expect(commandProgram('C:\\B\\blender.exe "%1"')).toBe('C:\\B\\blender.exe');
        expect(commandProgram('  ')).toBeNull();
    });
});

describe('who signed it', () => {
    const windows = (status: string, subject = '') => readAuthenticode('UNREAL', JSON.stringify({ status, subject }));
    it.each<[string, Signature, Signature]>([
        ['its maker', windows('Valid', 'CN="Epic Games, Inc.", O="Epic Games, Inc.", L=Cary, C=US'), 'MAKER'],
        ['somebody whose name begins like it', windows('Valid', 'CN=Epic Gamesmith, O=Epic Gamesmith, C=US'), 'OTHER'],
        ['somebody who writes the maker’s name into another part', windows('Valid', 'CN="x, O=Epic Games", O=Somebody, C=US'), 'OTHER'],
        ['and with more behind it', windows('Valid', 'CN="x, O=Epic Games, Inc.", O=Somebody, C=US'), 'OTHER'],
        ['a subject that cannot be read', windows('Valid', 'CN="x, O=Epic Games, Inc., C=US'), 'OTHER'],
        ['nobody', windows('NotSigned'), 'NONE'],
        ['its maker, and it was changed', windows('HashMismatch', 'O="Epic Games, Inc."'), 'BROKEN'],
        ['a maker whose word is not taken here', windows('NotTrusted', 'O="Epic Games, Inc."'), 'NOT_KNOWN'],
        ['an answer that is none', readAuthenticode('UNREAL', 'x'), 'NOT_KNOWN'],
        ['an answer that is null', readAuthenticode('UNREAL', 'null'), 'NOT_KNOWN'],
    ])('Windows: %s', (_who, said, is) => expect(said).toBe(is));

    it('macOS: the authority’s line, and only the developer’s', () => {
        const said = (text: string, over: object = {}) => ({ verified: true, trusted: true, text, ...over });
        const by = (name: string) => `Executable=/x\nAuthority=Developer ID Application: ${name} (AB12CD34EF)\nAuthority=Apple Root CA\n`;
        expect(readCodesign('UNITY', said(by('Unity Technologies ApS')))).toBe('MAKER');
        expect(readCodesign('UNITY', said(by('Autodesk, Inc.')))).toBe('OTHER');
        expect(readCodesign('MAYA', said(by('Autodesk, Inc.')))).toBe('MAKER');
        // The name on a certificate somebody made themselves.
        expect(readCodesign('MAYA', said(by('Autodesk, Inc.'), { trusted: false }))).toBe('OTHER');
        expect(readCodesign('MAYA', said('Signature=adhoc', { trusted: false }))).toBe('OTHER');
        expect(readCodesign('MAYA', said(by('Autodesk'), { verified: false, trusted: false }))).toBe('BROKEN');
        expect(readCodesign('MAYA', said('/x: code object is not signed at all', { verified: false, trusted: false }))).toBe('NONE');
    });

    it('a comma in quotes is in the name', () => {
        expect([organisationOf('CN=a, O="A, B, Inc.", C=US'), organisationOf('O=A B, C=US'), organisationOf('CN=a'), organisationOf('CN="a ""b"", O=x", O=C')]).toEqual(['A, B, Inc.', 'A B', null, 'C']);
    });

    it('it may start when its maker signed it, or the author chose it and it is whole, or there is nothing to ask', () => {
        const all: Signature[] = ['MAKER', 'OTHER', 'NONE', 'BROKEN', 'NOT_KNOWN'];
        expect(all.filter((s) => maySignedStart('win32', s, false))).toEqual(['MAKER']);
        expect(all.filter((s) => maySignedStart('darwin', s, true))).toEqual(['MAKER', 'OTHER', 'NONE', 'NOT_KNOWN']);
        expect(maySignedStart('linux', 'NOT_KNOWN', false)).toBe(true);
    });
});

it('what the author names is the program itself', () => {
    expect(programOfChoice('BLENDER', '/Applications/Blender 4.5.app')).toBe('/Applications/Blender 4.5.app/Contents/MacOS/Blender');
    expect(programOfChoice('MAYA', '/Applications/Autodesk/maya2027/Maya.app')).toBe('/Applications/Autodesk/maya2027/Maya.app/Contents/bin/maya');
    expect(programOfChoice('BLENDER', 'C:\\b\\Blender-Launcher.exe')).toBe('C:\\b\\blender.exe');
    expect(programOfChoice('UNITY', '/opt/my.app/Unity')).toBe('/opt/my.app/Unity');
});

it('a version is a short one that begins with a number', () => {
    expect(['4.5.1', ' 6000.7.1f1\n', '2027'].map(cleanVersion)).toEqual(['4.5.1', '6000.7.1f1', '2027']);
    expect(['', 'v4', '4.5 LTS', '4\u202e5', `4${'0'.repeat(60)}`, 45, null].map(cleanVersion)).toEqual([null, null, null, null, null, null, null]);
});

it('every tool leads to its maker’s own page, and nowhere else', () => {
    expect(TOOLS.map((t) => new URL(MAKERS_PAGE[t].url).host)).toEqual(expect.arrayContaining(['www.blender.org', 'www.autodesk.com', 'unity.com', 'www.unrealengine.com']));
});
