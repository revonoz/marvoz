import {
  clientNames,
  type Campaign,
  type ClientId,
  newTarget,
} from "./campaign";

// Research starting points only. Keep the portfolio out of the public client bundle.
const candidates: Record<ClientId, [string, string, string][]> = {
  capuf: [
    [
      "Monnit",
      "www.monnit.com/blog/monnit-news-briefs-december-2026/",
      "Ethernet gateways. Who updates production tests when a board revision ships?",
    ],
    [
      "Swift Sensors",
      "www.swiftsensors.com",
      "Wireless temperature sensors. Do variants need different calibration steps?",
    ],
    [
      "Digi International",
      "www.digi.com",
      "Gateways and RF modules. Which team maintains fixture software?",
    ],
    [
      "MultiTech",
      "multitech.com",
      "LoRaWAN devices. Are new variants creating a programming bottleneck?",
    ],
    [
      "Campbell Scientific",
      "www.campbellsci.com",
      "Data loggers. Which test steps change between models?",
    ],
    [
      "Sensaphone",
      "sensaphone.com",
      "Monitoring systems. How are sensor boards calibrated in production?",
    ],
    [
      "Ezurio",
      "www.ezurio.com",
      "Wireless modules. Is there a test station due for revision?",
    ],
    [
      "NCD",
      "ncd.io",
      "Industrial sensors. Are vibration sensors tested on a dedicated fixture?",
    ],
    [
      "RLE Technologies",
      "parameter-tech.com/rle/",
      "Monitoring devices. Who handles board programming and test records?",
    ],
    [
      "DwyerOmega",
      "www.dwyeromega.com/en-us/",
      "Measurement sensors. Does a product line need automated calibration?",
    ],
  ],
  mowito: [
    [
      "US Farathane",
      "www.usfarathane.com/capabilities",
      "Molding and automation. Is a new part variant changing inspection requirements?",
    ],
    [
      "Nifco America",
      "www.nifcousa.com/product/fasteners/",
      "Automotive clips. Is a multi-angle check feasible at line speed?",
    ],
    [
      "Plasman",
      "plasman.com",
      "Automotive finishing. Which defects are hard to inspect consistently?",
    ],
    [
      "Fisher Dynamics",
      "www.fisherco.com",
      "Welding and assembly. Is there a part family needing visual verification?",
    ],
    [
      "Flex-N-Gate",
      "flex-n-gate.com",
      "Automotive systems. Which plant is changing assembly inspection?",
    ],
    [
      "Gentex",
      "www.gentex.com",
      "Automotive vision products. Are any assembly checks being redesigned?",
    ],
    [
      "Magna",
      "www.magna.com",
      "Vehicle modules. Which line has the most frequent variant changeovers?",
    ],
    [
      "Lear",
      "www.lear.com",
      "Seating assemblies. Are component presence checks changing?",
    ],
    [
      "Methode Electronics",
      "www.methode.com",
      "Automotive electronics. Is visual inspection being reviewed for a new assembly?",
    ],
    [
      "DENSO",
      "www.denso.com/us-ca/en/",
      "Auto components. Which plant handles multi-variant inspection pilots?",
    ],
  ],
  empoise: [
    [
      "Tive",
      "www.tive.com/products/real-time-trackers",
      "Shipment trackers. Is a revision addressing mounting or reuse?",
    ],
    [
      "Link Labs",
      "www.link-labs.com/asset-tracking-technology",
      "AirFinder. Does the team own the physical tag design?",
    ],
    [
      "Sensitech",
      "www.sensitech.com/en/",
      "Temperature monitors. Is the next device changing how users handle it?",
    ],
    [
      "Intelyt",
      "intelyt.com",
      "Shipment sensors. Are tag attachment options under review?",
    ],
    [
      "Spireon",
      "www.spireon.com",
      "Trailer tracking. Is installation driving a hardware change?",
    ],
    [
      "Geotab",
      "www.geotab.com",
      "Vehicle trackers. Are new mounting constraints affecting the enclosure?",
    ],
    [
      "Samsara",
      "www.samsara.com",
      "Asset tags. What physical revisions are planned for field use?",
    ],
    [
      "Linxup",
      "www.linxup.com",
      "Fleet trackers. Does the product team control the housing design?",
    ],
    [
      "Tracki",
      "tracki.com",
      "GPS trackers. Is the team revisiting size, clips or charging access?",
    ],
    [
      "Trackimo",
      "trackimo.com",
      "Tracking devices. Is an accessory or enclosure revision underway?",
    ],
  ],
};
const proofLinks = {
  capuf: "https://capuf.in/pcb-testing-jigs-automation/",
  mowito: "https://www.mowito.ai/robotic-inspection-case-study",
  empoise: "https://www.empoise.com/",
};
const clientWebsites: Record<ClientId, string> = {
  capuf: "https://capuf.in",
  mowito: "https://www.mowito.ai",
  empoise: "https://www.empoise.com",
};
const profiles = {
  capuf: {
    offer: "PCB testing and production automation",
    market: "US industrial sensor and gateway manufacturers",
    roles: "Manufacturing test lead, hardware engineering manager",
    proof:
      "Test fixtures for industrial controllers, LoRaWAN gateways and battery-powered sensors.",
    scope:
      "Confirm supported production sites, remote commissioning and minimum project size.",
    template:
      "I saw your work on [device]. When a board variant changes, who updates production testing and calibration? I work with CAPUF on PCB test automation. Is there an active revision where outside test engineering could help?",
  },
  mowito: {
    offer: "Robotic visual inspection",
    market: "US automotive component plants with multiple part variants",
    roles: "Quality manager, plant automation lead, manufacturing engineer",
    proof:
      "Multi-angle inspection of automotive components with a robot-mounted camera.",
    scope:
      "Confirm on-site support, compatible robots, cycle times and integration partners.",
    template:
      "I saw your work on [component]. Is a team revisiting how it checks several sides of a part as variants change? I work with Mowito on robotic inspection. Could we discuss a station where this is an active project?",
  },
  empoise: {
    offer: "Industrial design for connected devices",
    market: "US asset tracking and sensor product teams",
    roles:
      "Hardware product manager, product director, head of industrial design",
    proof:
      "Portfolio examples include the Coin Mesh Network Sensor and Nimble N5 Asset Monitor.",
    scope:
      "Confirm available project references, prototype support and minimum engagement size.",
    template:
      "I saw [tracker or sensor]. Is there a device revision underway where mounting, handling or enclosure design is still open? I work with Empoise, an industrial design studio with experience in asset monitors and sensors.",
  },
};
export function seedCampaign(id: ClientId): Campaign {
  return {
    id,
    name: clientNames[id],
    website: clientWebsites[id],
    ...profiles[id],
    proof: profiles[id].proof + " " + proofLinks[id],
    exclusions: "",
    owner: "",
    fee: null,
    terms: "",
    cap: null,
    advance: 0,
    expenses: 0,
    audienceApproved: false,
    termsApproved: false,
    copyApproved: false,
    targets: candidates[id].map(([company, source, angle], i) =>
      newTarget(id + "-" + (i + 1), company, "https://" + source, angle),
    ),
  };
}
