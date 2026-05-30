/**
 * Upstream link detection (upper-left / left / lower-left) for incident propagation.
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
      return {
        leftLinkId: null,
        topLinkId: null,
        upperLeftLinkId: null,
        lowerLeftLinkId: null
      };
    }
    const index = nodeToLinks || buildNodeIndex(baseLinks);
    const c = centroid(incident.coords);
    const adjacent = new Set();
    [incident.from_node, incident.to_node].forEach((node) => {
      const ids = index.get(node);
      if (ids) ids.forEach((id) => adjacent.add(id));
    });
    adjacent.delete(incidentLinkId);

    const leftCandidates = [];
    adjacent.forEach((lid) => {
      const other = baseLinks.find((l) => l.link_id === lid);
      if (!other || !other.coords || !other.coords.length) return;
      const oc = centroid(other.coords);
      if (oc.x >= c.x) return;
      const dist = (oc.x - c.x) ** 2 + (oc.y - c.y) ** 2;
      leftCandidates.push({ lid, oc, dist });
    });

    let upperLeftLinkId = null;
    let lowerLeftLinkId = null;
    let leftLinkId = null;
    let upperDist = Infinity;
    let lowerDist = Infinity;
    let midDist = Infinity;

    leftCandidates.forEach(({ lid, oc, dist }) => {
      if (oc.y < c.y && dist < upperDist) {
        upperDist = dist;
        upperLeftLinkId = lid;
      }
      if (oc.y > c.y && dist < lowerDist) {
        lowerDist = dist;
        lowerLeftLinkId = lid;
      }
      const yDiff = Math.abs(oc.y - c.y);
      if (yDiff < midDist) {
        midDist = yDiff;
        leftLinkId = lid;
      }
    });

    return {
      leftLinkId,
      topLinkId: upperLeftLinkId,
      upperLeftLinkId,
      lowerLeftLinkId
    };
  }

  global.LinkTopology = {
    buildNodeIndex,
    findUpstreamLinks,
    centroid
  };
})(typeof window !== "undefined" ? window : globalThis);
