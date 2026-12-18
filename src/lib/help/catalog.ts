import { agencyGuides } from "./agency";
import { deliveryGuides } from "./delivery";
import { introGuides } from "./intro";
import { canAccessGuide, type Guide, type GuideRole } from "./model";
import { pipelineGuides } from "./pipeline";
import { platformGuides } from "./platform";
import { strategyGuides } from "./strategy";
import { visitorGuides } from "./visitor";

export const ALL_GUIDES: readonly Guide[] = [
  ...introGuides,
  ...agencyGuides,
  ...strategyGuides,
  ...pipelineGuides,
  ...deliveryGuides,
  ...platformGuides,
  ...visitorGuides,
];

export function getGuidesForStaff(
  role: GuideRole,
  hasLabAccess: boolean,
): Guide[] {
  return ALL_GUIDES.filter((guide) =>
    canAccessGuide(guide, role, hasLabAccess),
  );
}
