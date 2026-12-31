/** Counted work (Phase 14.3): one budget for a whole solve, spent a step at a time. Never a clock, which no two machines share. */
export class Steps {
    private spent = 0;

    constructor(private readonly max: number) {}

    /** False once it is spent: whoever asks stops there, and what was not worked out is not claimed. */
    take(n = 1): boolean {
        if (this.spent + n > this.max) return false;
        this.spent += n;
        return true;
    }
    get used(): number {
        return this.spent;
    }
    get left(): number {
        return this.max - this.spent;
    }
    /** A part of what is left, for one piece of the work; what it spends is spent here. */
    part(n: number): Steps {
        return new Share(this, Math.min(Math.max(0, Math.floor(n)), this.left));
    }
}

class Share extends Steps {
    constructor(private readonly of: Steps, max: number) {
        super(max);
    }
    override take(n = 1): boolean {
        if (n > this.left || !this.of.take(n)) return false;
        return super.take(n);
    }
}
