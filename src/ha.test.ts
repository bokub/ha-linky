import { createServer, Server } from 'node:http';
import { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import ws from 'websocket';

describe('HomeAssistantClient', () => {
  let httpServer: Server;
  let wsServer: ws.server;

  beforeEach(async () => {
    httpServer = createServer();
    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
    // Home Assistant sends each message in a single frame
    wsServer = new ws.server({ httpServer, autoAcceptConnections: true, fragmentOutgoingMessages: false });
    vi.stubEnv('WS_URL', `ws://127.0.0.1:${(httpServer.address() as AddressInfo).port}`);
  });

  afterEach(async () => {
    vi.unstubAllEnvs();
    wsServer.shutDown();
    await new Promise((resolve) => httpServer.close(resolve));
  });

  it('Reads the state of an entity when Home Assistant has thousands of them', async () => {
    const states = Array.from({ length: 5000 }, (_, i) => ({
      entity_id: `sensor.entity_${i}`,
      state: '0.1296',
      attributes: { unit_of_measurement: '€/kWh', friendly_name: 'x'.repeat(300) },
    }));

    wsServer.on('connect', (connection) => {
      connection.on('message', (message) => {
        const { id, type } = JSON.parse((message as ws.IUtf8Message).utf8Data);
        connection.sendUTF(
          JSON.stringify(type === 'auth' ? { type: 'auth_ok' } : { id, type: 'result', success: true, result: states }),
        );
      });
      connection.sendUTF(JSON.stringify({ type: 'auth_required' }));
    });

    const { HomeAssistantClient } = await import('./ha.js');
    const client = new HomeAssistantClient();
    await client.connect();

    expect(await client.getEntityState('sensor.entity_4999')).toEqual({ state: '0.1296', unit: '€/kWh' });

    client.disconnect();
  });
});
