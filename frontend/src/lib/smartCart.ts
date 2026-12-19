export interface CatalogueFeature {
  key: string;
  name: string;
  description?: string;
  category?: string;
  dependencies?: string[];
}

export interface CatalogueEdition {
  code: string;
  name: string;
  description?: string;
  customer_description?: string;
  monthly_price_inr: number;
  annual_price_inr: number;
  price_tag_label?: string;
  trial_enabled?: boolean;
  trial_days?: number;
  trial_claim_note?: string;
  feature_keys?: string[];
  limits?: Record<string, number>;
}

export interface CatalogueAddon {
  code: string;
  name: string;
  description?: string;
  billing_type?: string;
  monthly_price_inr: number;
  annual_price_inr: number;
  one_time_price_inr?: number;
  dependencies?: string[];
  feature_keys?: string[];
}

export interface CartAddonAnalysis {
  addon: CatalogueAddon;
  effectiveCycle: "monthly" | "annual" | "one_time";
  priceInr: number;
  featureKeys: string[];
  overlappingFeatures: string[];
  newFeatures: string[];
  isRedundant: boolean;
  isAlreadyActive: boolean;
  missingDependencies: string[];
}

export interface CartAnalysis {
  edition: CatalogueEdition | null;
  editionPriceInr: number;
  addonItems: CartAddonAnalysis[];
  totalInr: number;
  warnings: string[];
  blockers: string[];
  coveredFeatures: string[];
  canCheckout: boolean;
  isEmpty: boolean;
}

export function addonPriceForCycle(addon: CatalogueAddon, cycle: "monthly" | "annual"): {
  effectiveCycle: "monthly" | "annual" | "one_time";
  priceInr: number;
} {
  if (addon.billing_type === "one_time") {
    return {
      effectiveCycle: "one_time",
      priceInr: Number(addon.one_time_price_inr ?? addon.monthly_price_inr ?? 0),
    };
  }
  return {
    effectiveCycle: cycle,
    priceInr: Number(cycle === "annual" ? addon.annual_price_inr : addon.monthly_price_inr) || 0,
  };
}

export function editionPriceForCycle(edition: CatalogueEdition, cycle: "monthly" | "annual"): number {
  return Number(cycle === "annual" ? edition.annual_price_inr : edition.monthly_price_inr) || 0;
}

/**
 * Compute recursive feature dependencies missing from a covered set.
 */
function findMissingFeatureDeps(
  covered: Set<string>,
  featuresMap: Map<string, CatalogueFeature>
): string[] {
  const missing = new Set<string>();
  for (const fk of covered) {
    const feat = featuresMap.get(fk);
    if (!feat?.dependencies) continue;
    for (const dep of feat.dependencies) {
      if (!covered.has(dep)) {
        missing.add(dep);
      }
    }
  }
  return Array.from(missing).sort();
}

export function analyzeCart(params: {
  editions: CatalogueEdition[];
  addons: CatalogueAddon[];
  features?: CatalogueFeature[];
  cartEditionCode: string | null;
  cartAddonCodes: string[];
  billingCycle: "monthly" | "annual";
  activeFeatures?: string[];
  activeAddonCodes?: string[];
  requireEdition?: boolean;
}): CartAnalysis {
  const {
    editions,
    addons,
    features = [],
    cartEditionCode,
    cartAddonCodes,
    billingCycle,
    activeFeatures = [],
    activeAddonCodes = [],
    requireEdition = false,
  } = params;

  const featuresMap = new Map(features.map((f) => [f.key, f]));
  const edition = cartEditionCode ? editions.find((e) => e.code === cartEditionCode) ?? null : null;
  const editionPriceInr = edition ? editionPriceForCycle(edition, billingCycle) : 0;

  // Base covered features: either the replacement cart edition's features OR the customer's existing org features
  const covered = new Set<string>(
    edition ? edition.feature_keys || [] : activeFeatures
  );
  const activeAddonSet = new Set(activeAddonCodes);

  const warnings: string[] = [];
  const blockers: string[] = [];
  const addonItems: CartAddonAnalysis[] = [];
  let totalInr = editionPriceInr;

  const seenAddons = new Set<string>();
  for (const code of cartAddonCodes) {
    if (seenAddons.has(code)) {
      blockers.push(`Duplicate add-on '${code}' cannot appear twice in the cart.`);
      continue;
    }
    seenAddons.add(code);

    const addon = addons.find((a) => a.code === code);
    if (!addon) continue;

    const adFeatures = addon.feature_keys || [];
    const overlappingFeatures = adFeatures.filter((f) => covered.has(f)).sort();
    const newFeatures = adFeatures.filter((f) => !covered.has(f)).sort();
    const isAlreadyActive = activeAddonSet.has(addon.code);
    const isRedundant = adFeatures.length > 0 && newFeatures.length === 0;

    if (isAlreadyActive) {
      blockers.push(`'${addon.name}' is already active on your organisation.`);
    } else if (isRedundant) {
      const src = edition ? edition.name : "your active plan or earlier cart items";
      blockers.push(
        `'${addon.name}' is 100% covered by ${src} (${overlappingFeatures.join(", ")}) — remove it to proceed.`
      );
    } else if (overlappingFeatures.length > 0) {
      warnings.push(
        `'${addon.name}' has partial overlap (${overlappingFeatures.join(", ")} already included); adds ${newFeatures.join(", ")}.`
      );
    }

    const { effectiveCycle, priceInr } = addonPriceForCycle(addon, billingCycle);
    totalInr += priceInr;
    adFeatures.forEach((f) => covered.add(f));

    const missingAddonDeps = (addon.dependencies || []).filter((d) => !covered.has(d));
    const missingFeatDeps = findMissingFeatureDeps(covered, featuresMap);
    const missingDependencies = Array.from(new Set([...missingAddonDeps, ...missingFeatDeps])).sort();
    if (missingDependencies.length > 0) {
      blockers.push(
        `'${addon.name}' requires missing prerequisite feature(s): ${missingDependencies.join(", ")}.`
      );
    }

    addonItems.push({
      addon,
      effectiveCycle,
      priceInr,
      featureKeys: adFeatures,
      overlappingFeatures,
      newFeatures,
      isRedundant,
      isAlreadyActive,
      missingDependencies,
    });
  }

  const isEmpty = !edition && addonItems.length === 0;
  if (requireEdition && !edition && !isEmpty) {
    blockers.push("Select a base package edition first so your new organisation has a plan.");
  }

  return {
    edition,
    editionPriceInr,
    addonItems,
    totalInr,
    warnings,
    blockers,
    coveredFeatures: Array.from(covered).sort(),
    canCheckout: !isEmpty && blockers.length === 0 && totalInr > 0,
    isEmpty,
  };
}

export interface AddonSelectionAttempt {
  accepted: boolean;
  nextAddonCodes: string[];
  notice?: {
    title: string;
    description: string;
    variant: "success" | "info" | "error";
  };
}

/**
 * Evaluate adding or toggling an add-on in the cart with overlap & prerequisite explanations.
 */
export function evaluateAddonToggle(params: {
  addon: CatalogueAddon;
  editions: CatalogueEdition[];
  addons: CatalogueAddon[];
  features?: CatalogueFeature[];
  cartEditionCode: string | null;
  cartAddonCodes: string[];
  activeFeatures?: string[];
  activeAddonCodes?: string[];
  requireEdition?: boolean;
}): AddonSelectionAttempt {
  const {
    addon,
    editions,
    addons,
    features = [],
    cartEditionCode,
    cartAddonCodes,
    activeFeatures = [],
    activeAddonCodes = [],
    requireEdition = false,
  } = params;

  if (cartAddonCodes.includes(addon.code)) {
    return {
      accepted: true,
      nextAddonCodes: cartAddonCodes.filter((c) => c !== addon.code),
      notice: {
        title: "Removed from Cart",
        description: `${addon.name} removed from your cart.`,
        variant: "info",
      },
    };
  }

  if (activeAddonCodes.includes(addon.code)) {
    return {
      accepted: false,
      nextAddonCodes: cartAddonCodes,
      notice: {
        title: "Already Active",
        description: `${addon.name} is already active on your organisation.`,
        variant: "info",
      },
    };
  }

  if (requireEdition && !cartEditionCode) {
    return {
      accepted: false,
      nextAddonCodes: cartAddonCodes,
      notice: {
        title: "Select Base Package First",
        description: `Choose a base package (e.g. Bidding Only or Starter) before adding ${addon.name}.`,
        variant: "info",
      },
    };
  }

  const edition = cartEditionCode ? editions.find((e) => e.code === cartEditionCode) ?? null : null;
  const covered = new Set<string>(edition ? edition.feature_keys || [] : activeFeatures);
  for (const existingCode of cartAddonCodes) {
    const existing = addons.find((a) => a.code === existingCode);
    (existing?.feature_keys || []).forEach((f) => covered.add(f));
  }

  const adFeatures = addon.feature_keys || [];
  const overlapping = adFeatures.filter((f) => covered.has(f));
  const newlyUnlocked = adFeatures.filter((f) => !covered.has(f));

  if (adFeatures.length > 0 && newlyUnlocked.length === 0) {
    const source = edition ? `${edition.name}` : "your current plan & cart";
    return {
      accepted: false,
      nextAddonCodes: cartAddonCodes,
      notice: {
        title: "Overlapping Features — Already Included",
        description: `${addon.name} was not added because all of its features (${overlapping.join(", ")}) are already covered by ${source}.`,
        variant: "info",
      },
    };
  }

  const featuresMap = new Map(features.map((f) => [f.key, f]));
  const proposedCovered = new Set(covered);
  adFeatures.forEach((f) => proposedCovered.add(f));
  const missingAddonDeps = (addon.dependencies || []).filter((d) => !proposedCovered.has(d));
  const missingFeatDeps = findMissingFeatureDeps(proposedCovered, featuresMap);
  const missingDeps = Array.from(new Set([...missingAddonDeps, ...missingFeatDeps])).sort();

  if (missingDeps.length > 0) {
    const depNames = missingDeps.map((k) => featuresMap.get(k)?.name || k);
    return {
      accepted: false,
      nextAddonCodes: cartAddonCodes,
      notice: {
        title: "Prerequisite Required",
        description: `${addon.name} requires ${depNames.join(", ")} first. Add the prerequisite module or upgrade your base plan.`,
        variant: "error",
      },
    };
  }

  const nextAddonCodes = [...cartAddonCodes, addon.code];
  if (overlapping.length > 0) {
    return {
      accepted: true,
      nextAddonCodes,
      notice: {
        title: "Added with Partial Overlap Notice",
        description: `${addon.name} added. Note: ${overlapping.join(", ")} already included; you gain ${newlyUnlocked.join(", ")}.`,
        variant: "info",
      },
    };
  }

  return {
    accepted: true,
    nextAddonCodes,
    notice: {
      title: "Added to Cart",
      description: `${addon.name} added to your subscription cart.`,
      variant: "success",
    },
  };
}
