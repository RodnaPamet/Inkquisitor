import { describeAdapterContract } from '../../../helpers/adapter-contract';
import { makeBlenderSubject } from '../../../helpers/blender-tool';

describeAdapterContract('Blender, on a runner that starts nothing', { writes: true, make: () => makeBlenderSubject() });
