/**
 * A relay in front of a TCP endpoint, so a test can take a service away as
 * an outage does: down, it cuts every connection and refuses new ones;
 * silent, it takes connections and passes nothing on. Up, it passes every
 * byte both ways untouched.
 */
import { connect, createServer, type Server, type Socket } from 'node:net';

type State = 'up' | 'down' | 'silent';

export interface OutageRelay {
  /** Where a client reaches the service through the relay. */
  readonly endpoint: string;
  /** Cuts every connection and refuses new ones. */
  goDown(): void;
  /** Takes connections and answers nothing on them. */
  goSilent(): void;
  comeBack(): void;
  close(): Promise<void>;
}

export async function startOutageRelay(target: string): Promise<OutageRelay> {
  const { hostname, port: targetPort } = new URL(target);
  const sockets = new Set<Socket>();
  let state: State = 'up';

  const keep = (socket: Socket): void => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
    // A cut connection is what this relay is for: its error is no failure of the test.
    socket.on('error', () => socket.destroy());
  };
  const cutAll = (): void => {
    for (const socket of sockets) {
      socket.destroy();
    }
  };

  const server: Server = createServer((client) => {
    if (state === 'down') {
      client.destroy();
      return;
    }
    keep(client);
    if (state === 'silent') {
      return;
    }
    const upstream = connect(Number(targetPort), hostname);
    keep(upstream);
    client.pipe(upstream);
    upstream.pipe(client);
    client.on('close', () => upstream.destroy());
    upstream.on('close', () => client.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  if (address === null || typeof address === 'string') {
    throw new Error('The outage relay listens on no TCP port.');
  }

  return {
    endpoint: `http://127.0.0.1:${String(address.port)}`,
    goDown: () => {
      state = 'down';
      cutAll();
    },
    goSilent: () => {
      state = 'silent';
      cutAll();
    },
    comeBack: () => {
      state = 'up';
      cutAll();
    },
    close: () =>
      new Promise<void>((resolve) => {
        cutAll();
        server.close(() => { resolve(); });
      }),
  };
}
