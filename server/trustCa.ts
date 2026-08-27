import tls from "node:tls";

try {
  if (typeof tls.getCACertificates === "function" && typeof tls.setDefaultCACertificates === "function") {
    const bundled = tls.getCACertificates("bundled");
    const system = tls.getCACertificates("system");
    tls.setDefaultCACertificates([...bundled, ...system]);
  }
} catch (err) {
  console.warn("Could not load system CA certificates", err);
}
