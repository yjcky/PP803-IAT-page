/**
 * Upstream link detection (left / top neighbors) for incident propagation.
 */
(function (global) {
  function centroid(coords) {
    if (!coords || !coords.length) return { x: 0, y: 0 };
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < coords.length; i++) {
      sx += coords[i][0];
      sy += coords[i][1];
    }
    return { x: sx / coords.length, y: sy / coords.length };
  }

  function buildNodeIndex(baseLinks) {
    const nodeToLinks = new Map();
    baseLinks.forEach((link) => {
      [link.from_node, link.to_node].forEach((node) => {
        if (!nodeToLinks.has(node)) nodeToLinks.set(node, new Set());
        nodeToLinks.get(node).add(link.link_id);
      });
    });
    return nodeToLinks;
  }

  function findUpstreamLinks(incidentLinkId, baseLinks, nodeToLinks) {
    const incident = baseLinks.find((l) => l.link_id === incidentLinkId);
    if (!incident || !incident.coords || incident.coords.length < 2) {
      return { leftLinkId: null, topLinkId: null };
    }
    const index = nodeToLinks || buildNodeIndex(baseLinks);
    const c = centroid(incident.coords);
    const adjacent = new Set();
    [incident.from_node, incident.to_node].forEach((node) => {
      const ids = index.get(node);
      if (ids) ids.forEach((id) => adjacent.add(id));
    });
    adjacent.delete(incidentLinkId);

    let leftLinkId = null;
    let topLinkId = null;
    let leftDist = Infinity;
    let topDist = Infinity;

    adjacent.forEach((lid) => {
      const other = baseLinks.find((l) => l.link_id === lid);
      if (!other || !other.coords || !other.coords.length) return;
      const oc = centroid(other.coords);
      const dist = (oc.x - c.x) ** 2 + (oc.y - c.y) ** 2;
      if (oc.x < c.x && dist < leftDist) {
        leftDist = dist;
        leftLinkId = lid;
      }
      if (oc.y < c.y && dist < topDist) {
        topDist = dist;
        topLinkId = lid;
      }
    });

    return { leftLinkId, topLinkId };
  }

  global.LinkTopology = {
    buildNodeIndex,
    findUpstreamLinks,
    centroid
  };
})(typeof window !== "undefined" ? window : globalThis);
