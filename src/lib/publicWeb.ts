import dns from "node:dns/promises";
import net from "node:net";
import ipaddr from "ipaddr.js";
import { Agent, fetch as request } from "undici";

export function isPrivateOrReservedIp(value: string) {
  try {
    const address = ipaddr.process(value.replace(/^\[|\]$/g, ""));
    return (
      address.range() !== "unicast" ||
      (address.kind() === "ipv6" && !address.match(ipaddr.parse("2000::"), 3))
    );
  } catch {
    return true;
  }
}
export async function publicAddress(host: string) {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (
    !/^[a-z0-9.-]+$/.test(name) ||
    net.isIP(name) ||
    !name.includes(".") ||
    /\.(local|internal|localhost)$/.test(name)
  )
    throw Error("A public website domain is required.");
  const records = await dns.lookup(name, { all: true });
  if (!records.length || records.some((r) => isPrivateOrReservedIp(r.address)))
    throw Error("This domain is unavailable for public analysis.");
  return records.find((r) => r.family === 4) || records[0];
}
export async function assertSafePublicHost(host: string) {
  await publicAddress(host);
}

export async function publicFetch(
  input: string,
  options: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
    redirect?: string;
  } = {},
  limit = 2_000_000,
) {
  let url = new URL(input);
  let currentMethod = options.method || "GET";
  let currentBody = options.body;
  const signal = options.signal || AbortSignal.timeout(8000);
  for (let redirects = 0; redirects <= 5; redirects++) {
    if (
      !["http:", "https:"].includes(url.protocol) ||
      url.username ||
      url.password ||
      url.port
    )
      throw Error("Only public HTTP and HTTPS sites are supported.");
    const record = await publicAddress(url.hostname);
    signal.throwIfAborted();
    // Connect to exactly the address checked above, retaining the original host for TLS.
    const dispatcher = new Agent({
      connect: {
        autoSelectFamily: false,
        lookup: (_host, _opts, callback) =>
          callback(null, record.address, record.family),
      },
    });
    try {
      const result = await request(url, {
        dispatcher,
        redirect: "manual",
        signal,
        headers: options.headers,
        method: currentMethod,
        ...(currentBody !== undefined ? { body: currentBody } : {}),
      });
      const location = result.headers.get("location");
      if (
        location &&
        [301, 302, 303, 307, 308].includes(result.status) &&
        options.redirect !== "manual"
      ) {
        await result.body?.cancel();
        if ([301, 302, 303].includes(result.status)) {
          currentMethod = "GET";
          currentBody = undefined;
        }
        url = new URL(location, url);
        continue;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      if (result.body)
        for await (const bytes of result.body) {
          total += bytes.length;
          if (total > limit)
            throw Error("Page exceeded the analysis size limit.");
          chunks.push(Buffer.from(bytes));
        }
      const buffer = Buffer.concat(chunks);
      const headers = new Headers();
      result.headers.forEach((v, k) => headers.set(k, v));
      return {
        ok: result.ok,
        status: result.status,
        url: url.href,
        headers,
        buffer,
        text: async () => buffer.toString("utf8"),
      };
    } finally {
      await dispatcher.destroy();
    }
  }
  throw Error("Too many redirects.");
}
