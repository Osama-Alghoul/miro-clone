// Browser globals some app modules touch when they load (the tests never use them).
(globalThis as any).window ??= globalThis;
