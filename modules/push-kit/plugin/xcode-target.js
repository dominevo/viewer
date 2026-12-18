"use strict";

const fs = require("fs");
const path = require("path");
const PBXFile = require("xcode/lib/pbxFile");

/** Quotes a value the way the pbxproj writer expects it. */
const q = (value) => `"${value}"`;

function listSwift(dir) {
  return fs
    .readdirSync(dir)
    .filter((file) => file.endsWith(".swift"))
    .sort();
}

/**
 * Adds the extension target to an `xcode` project object. Idempotent: a second
 * run on a project that already has the target does nothing, so
 * `prebuild` without `--clean` stays safe.
 */
function addExtensionTarget(project, { options, spec, iosRoot, kitIosDir, version, buildNumber }) {
  const name = spec.name;
  // A target the writer saved is stored quoted (`name = "X"`); one added in this run is not. Look for both.
  if (project.pbxTargetByName(name) || project.pbxTargetByName(q(name))) return;

  const objects = project.hash.project.objects;
  // `addTarget` writes the embed phase and the app dependency; it needs these
  // two sections to exist, and a fresh Expo project has neither.
  objects.PBXTargetDependency = objects.PBXTargetDependency || {};
  objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};

  const bundleId = `${options.bundleIdentifier}.${spec.bundleSuffix}`;
  const target = addTargetEmbeddedIn(project, spec, bundleId);
  project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", target.uuid);
  project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", target.uuid);
  project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);

  // Group of the generated files (Info.plist, entitlements) under ios/<name>.
  const generatedGroup = project.pbxCreateGroup(name, name);
  project.addFile("Info.plist", generatedGroup);
  project.addFile(`${name}.entitlements`, generatedGroup);
  if (spec.storyboard) {
    // The storyboard is a RESOURCE of this target: without it in the Resources phase the bundle has no
    // MainInterface and the extension never instantiates its controller.
    addStoryboard(project, spec.storyboard.fileName, generatedGroup, target.uuid);
  }
  // A watch widget's images (the launcher's mark): a catalog compiled into THIS extension.
  if (spec.assetCatalog) addAssetCatalog(project, spec.assetCatalog, generatedGroup, target.uuid);
  // The intent parameter titles: one `Localizable.strings` per language, in THIS extension's Resources phase.
  const stringLanguages = Object.keys(spec.localizedStrings || {});
  if (stringLanguages.length > 0) addLocalizedStrings(project, "Localizable.strings", stringLanguages, generatedGroup, target.uuid);
  if (spec.appIcon) {
    // A plain resource of THIS target: the header reads it from the extension bundle.
    project.addResourceFile(spec.appIcon.fileName, { target: target.uuid }, generatedGroup);
  }
  attachToMainGroup(project, generatedGroup, name);

  // One group per source folder, pointing OUT of ios/ at the kit: the files
  // are compiled where they live.
  const relativeKit = path.relative(iosRoot, kitIosDir).split(path.sep).join("/");
  for (const folder of spec.folders) {
    const group = project.pbxCreateGroup(`${name}${folder}`, q(`${relativeKit}/${folder}`));
    for (const file of listSwift(path.join(kitIosDir, folder))) {
      addSource(project, file, group, target.uuid);
    }
    attachToMainGroup(project, group, `${name}${folder}`);
  }

  const common = {
    CLANG_ENABLE_MODULES: "YES",
    CODE_SIGN_ENTITLEMENTS: q(`${name}/${name}.entitlements`),
    CODE_SIGN_STYLE: "Automatic",
    CURRENT_PROJECT_VERSION: q(buildNumber),
    DEVELOPMENT_TEAM: options.teamId,
    GENERATE_INFOPLIST_FILE: "NO",
    INFOPLIST_FILE: q(`${name}/Info.plist`),
    MARKETING_VERSION: q(version || "1.0.0"),
    PRODUCT_BUNDLE_IDENTIFIER: q(bundleId),
    SKIP_INSTALL: "YES",
    SWIFT_VERSION: "5.0",
    APPLICATION_EXTENSION_API_ONLY: "YES",
    ...platformSettings(options, spec),
  };
  const configurations = project.pbxXCBuildConfigurationSection();
  for (const key of Object.keys(configurations)) {
    const entry = configurations[key];
    if (typeof entry !== "object" || !entry.buildSettings) continue;
    if (entry.buildSettings.PRODUCT_NAME !== q(name)) continue;
    Object.assign(entry.buildSettings, common);
    if (spec.linkFrameworks) {
      entry.buildSettings.OTHER_LDFLAGS = [
        q("$(inherited)"),
        ...spec.linkFrameworks.flatMap((framework) => [q("-framework"), q(framework)]),
      ];
    }
    if (entry.name === "Debug") {
      entry.buildSettings.SWIFT_ACTIVE_COMPILATION_CONDITIONS = q("DEBUG $(inherited)");
      entry.buildSettings.SWIFT_OPTIMIZATION_LEVEL = q("-Onone");
    }
  }

  project.addTargetAttribute("DevelopmentTeam", options.teamId, target);
}

/** The SDK, device family and deployment target of an extension: the iOS ones unless the spec says watchOS. */
function platformSettings(options, spec) {
  if (spec.platform === "watchos") {
    return {
      SDKROOT: "watchos",
      SUPPORTED_PLATFORMS: q("watchos watchsimulator"),
      TARGETED_DEVICE_FAMILY: "4",
      WATCHOS_DEPLOYMENT_TARGET: spec.deploymentTarget,
    };
  }
  return {
    IPHONEOS_DEPLOYMENT_TARGET: spec.deploymentTarget || options.deploymentTarget,
    TARGETED_DEVICE_FAMILY: q("1,2"),
  };
}

/**
 * `addTarget` embeds an extension in, and makes it a dependency of, the project's FIRST target (the iOS app). An
 * extension that belongs to the watch app takes the watch target's place for that call, so the embed phase and the
 * dependency land there instead.
 */
function addTargetEmbeddedIn(project, spec, bundleId) {
  if (!spec.parentName) return project.addTarget(spec.name, "app_extension", spec.name, bundleId);
  const parent = project.pbxTargetByName(q(spec.parentName)) || project.pbxTargetByName(spec.parentName);
  if (!parent) throw new Error(`push-kit: ${spec.name} is embedded in ${spec.parentName}, which is not in the project`);
  const original = project.getFirstTarget;
  const parentUuid = Object.keys(project.pbxNativeTargetSection()).find(
    (key) => project.pbxNativeTargetSection()[key] === parent,
  );
  project.getFirstTarget = () => ({ uuid: parentUuid, firstTarget: parent });
  try {
    const target = project.addTarget(spec.name, "app_extension", spec.name, bundleId);
    moveProductToOwnPhase(project, parent, spec.name);
    return target;
  } finally {
    project.getFirstTarget = original;
  }
}

/**
 * The library adds the product to the FIRST "Copy Files" phase it finds, whatever target owns it, which is the iOS
 * app's. Moves the product's build file into the phase `addTarget` just created in the parent.
 */
function moveProductToOwnPhase(project, parent, name) {
  const phases = project.hash.project.objects.PBXCopyFilesBuildPhase;
  const copyPhases = parent.buildPhases.map((p) => phases[p.value]).filter(Boolean);
  const own = copyPhases[copyPhases.length - 1];
  if (!own) throw new Error(`push-kit: no embed phase was created for ${name}`);
  for (const phase of Object.values(phases)) {
    if (typeof phase !== "object" || phase === own || !phase.files) continue;
    const moved = phase.files.filter((file) => String(file.comment).startsWith(`${name}.appex`));
    if (moved.length === 0) continue;
    phase.files = phase.files.filter((file) => !moved.includes(file));
    own.files.push(...moved);
  }
}

/**
 * `addSourceFile` refuses a path the project already has a reference for, so
 * the second extension would get none of the shared core. Reuse the existing
 * file reference and give THIS target its own build file.
 */
function addSource(project, file, group, targetUuid) {
  if (project.addSourceFile(file, { target: targetUuid }, group)) return;
  const references = project.pbxFileReferenceSection();
  const refKey = Object.keys(references).find(
    (key) => !key.endsWith("_comment") && [file, `"${file}"`].includes(references[key].path),
  );
  if (!refKey) throw new Error(`push-kit: no file reference for ${file}`);
  const entry = new PBXFile(file, { target: targetUuid });
  entry.fileRef = refKey;
  entry.target = targetUuid;
  entry.uuid = project.generateUuid();
  project.addToPbxBuildFileSection(entry);
  project.addToPbxSourcesBuildPhase(entry);
}

/**
 * Puts the storyboard in THIS target's Resources phase, typed `file.storyboard`. The `xcode` library types it
 * "unknown" and Xcode copies an unknown file instead of compiling it, so the bundle would hold a source
 * storyboard the system cannot load. It returns `false` for a path the project already references (the app's own
 * MainInterface, say); the reference is then reused and only this target gets a build file.
 */
function addStoryboard(project, fileName, group, targetUuid) {
  const added = project.addResourceFile(fileName, { target: targetUuid }, group);
  const references = project.pbxFileReferenceSection();
  if (added) {
    references[added.fileRef].lastKnownFileType = "file.storyboard";
    return;
  }
  const refKey = Object.keys(references).find(
    (key) => !key.endsWith("_comment") && [fileName, `"${fileName}"`].includes(references[key].path),
  );
  if (!refKey) throw new Error(`push-kit: no file reference for ${fileName}`);
  references[refKey].lastKnownFileType = "file.storyboard";
  const entry = new PBXFile(fileName, { target: targetUuid });
  entry.fileRef = refKey;
  entry.target = targetUuid;
  entry.uuid = project.generateUuid();
  project.addToPbxBuildFileSection(entry);
  project.addToPbxResourcesBuildPhase(entry);
}

/**
 * Adds the watchOS app target (single-target, watchOS 7+) and embeds it in the iOS app through an
 * "Embed Watch Content" copy phase. Idempotent like `addExtensionTarget`.
 */
function addWatchTarget(project, { options, spec, iosRoot, kitIosDir, version, buildNumber }) {
  const name = spec.name;
  if (project.pbxTargetByName(name) || project.pbxTargetByName(q(name))) return;

  const objects = project.hash.project.objects;
  objects.PBXTargetDependency = objects.PBXTargetDependency || {};
  objects.PBXContainerItemProxy = objects.PBXContainerItemProxy || {};

  const bundleId = `${options.bundleIdentifier}.${spec.bundleSuffix}`;
  const target = project.addTarget(name, "application", name, bundleId);
  // The embed phase lives in the iOS app (first target), and copies the product into `<app>.app/Watch`.
  project.addBuildPhase(
    [`${name}.app`],
    "PBXCopyFilesBuildPhase",
    "Embed Watch Content",
    project.getFirstTarget().uuid,
    "watch2_app",
    q("$(CONTENTS_FOLDER_PATH)/Watch"),
  );
  project.addBuildPhase([], "PBXSourcesBuildPhase", "Sources", target.uuid);
  project.addBuildPhase([], "PBXResourcesBuildPhase", "Resources", target.uuid);
  project.addBuildPhase([], "PBXFrameworksBuildPhase", "Frameworks", target.uuid);

  const generatedGroup = project.pbxCreateGroup(name, name);
  project.addFile("Info.plist", generatedGroup);
  project.addFile(`${name}.entitlements`, generatedGroup);
  if (spec.assetCatalog) addAssetCatalog(project, spec.assetCatalog, generatedGroup, target.uuid);
  const languages = Object.keys(spec.localizedInfoPlist || {});
  if (languages.length > 0) addLocalizedStrings(project, "InfoPlist.strings", languages, generatedGroup, target.uuid);
  attachToMainGroup(project, generatedGroup, name);

  const relativeKit = path.relative(iosRoot, kitIosDir).split(path.sep).join("/");
  for (const folder of spec.folders) {
    const group = project.pbxCreateGroup(`${name}${folder}`, q(`${relativeKit}/${folder}`));
    for (const file of listSwift(path.join(kitIosDir, folder))) {
      addSource(project, file, group, target.uuid);
    }
    attachToMainGroup(project, group, `${name}${folder}`);
  }

  for (const folder of spec.resourceFolders || []) {
    const group = project.pbxCreateGroup(`${name}${folder}`, q(`${relativeKit}/${folder}`));
    for (const file of fs.readdirSync(path.join(kitIosDir, folder)).filter((f) => !f.startsWith(".")).sort()) {
      if (!project.addResourceFile(file, { target: target.uuid }, group)) {
        throw new Error(`push-kit: no file reference for ${file}`);
      }
    }
    attachToMainGroup(project, group, `${name}${folder}`);
  }

  const common = {
    ASSETCATALOG_COMPILER_APPICON_NAME: "AppIcon",
    // The project-level list names the iOS app's alternate icons; this catalog has none of them.
    ASSETCATALOG_COMPILER_ALTERNATE_APPICON_NAMES: q(""),
    ASSETCATALOG_COMPILER_GENERATE_SWIFT_ASSET_SYMBOL_EXTENSIONS: "YES",
    CODE_SIGN_ENTITLEMENTS: q(`${name}/${name}.entitlements`),
    CODE_SIGN_STYLE: "Automatic",
    CURRENT_PROJECT_VERSION: q(buildNumber),
    DEVELOPMENT_TEAM: options.teamId,
    GENERATE_INFOPLIST_FILE: "NO",
    INFOPLIST_FILE: q(`${name}/Info.plist`),
    LD_RUNPATH_SEARCH_PATHS: q("$(inherited) @executable_path/Frameworks"),
    MARKETING_VERSION: q(version || "1.0.0"),
    PRODUCT_BUNDLE_IDENTIFIER: q(bundleId),
    SDKROOT: "watchos",
    SKIP_INSTALL: "YES",
    SUPPORTED_PLATFORMS: q("watchos watchsimulator"),
    SWIFT_VERSION: "5.0",
    TARGETED_DEVICE_FAMILY: "4",
    WATCHOS_DEPLOYMENT_TARGET: options.watchDeploymentTarget,
  };
  const configurations = project.pbxXCBuildConfigurationSection();
  for (const key of Object.keys(configurations)) {
    const entry = configurations[key];
    if (typeof entry !== "object" || !entry.buildSettings) continue;
    if (entry.buildSettings.PRODUCT_NAME !== q(name)) continue;
    Object.assign(entry.buildSettings, common);
    if (entry.name === "Debug") {
      entry.buildSettings.SWIFT_ACTIVE_COMPILATION_CONDITIONS = q("DEBUG $(inherited)");
      entry.buildSettings.SWIFT_OPTIMIZATION_LEVEL = q("-Onone");
    }
  }

  project.addTargetAttribute("DevelopmentTeam", options.teamId, target);
}

/** The catalog is a RESOURCE of the watch target, typed as a catalog so Xcode compiles it (and its AppIcon). */
function addAssetCatalog(project, fileName, group, targetUuid) {
  const added = project.addResourceFile(fileName, { target: targetUuid }, group);
  if (!added) throw new Error(`push-kit: no file reference for ${fileName}`);
  project.pbxFileReferenceSection()[added.fileRef].lastKnownFileType = "folder.assetcatalog";
}

/**
 * A `.strings` table (`InfoPlist.strings`, `Localizable.strings`) as a localized variant group of THIS target's
 * Resources phase: one `<language>.lproj` file per language, so the system picks the text by the device language. The
 * phase is the target's own (the library would otherwise use the first target's), and the languages join the
 * project's known regions.
 */
function addLocalizedStrings(project, tableName, languages, group, targetUuid) {
  const variant = project.pbxCreateVariantGroup(tableName);
  for (const language of languages) {
    // Not `addResourceFile`: it refuses a path the project already holds, and every target carries its own
    // `en.lproj/Localizable.strings` (a different file in its own generated directory).
    const file = new PBXFile(`${language}.lproj/${tableName}`, { target: targetUuid, variantGroup: true });
    file.uuid = project.generateUuid();
    file.fileRef = project.generateUuid();
    file.target = targetUuid;
    project.addToPbxFileReferenceSection(file);
    project.addToPbxVariantGroup(file, variant);
    const reference = project.pbxFileReferenceSection()[file.fileRef];
    reference.name = language;
    reference.lastKnownFileType = "text.plist.strings";
    project.addKnownRegion(language);
  }
  const entry = new PBXFile(tableName, { target: targetUuid });
  entry.fileRef = variant;
  entry.target = targetUuid;
  entry.uuid = project.generateUuid();
  project.addToPbxBuildFileSection(entry);
  project.addToPbxResourcesBuildPhase(entry);
  project.addToPbxGroup({ fileRef: variant, basename: tableName }, group);
}

function attachToMainGroup(project, groupKey, comment) {
  const mainGroupId = project.getFirstProject().firstProject.mainGroup;
  const main = project.getPBXGroupByKey(mainGroupId);
  if (main && !main.children.some((child) => child.value === groupKey)) {
    main.children.push({ value: groupKey, comment });
  }
}

module.exports = { addExtensionTarget, addWatchTarget };
