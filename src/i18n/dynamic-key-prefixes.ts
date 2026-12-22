/**
 * Every translation key the viewer BUILDS (a template literal or a `+` with a hole)
 * is declared here, with where its suffixes come from. `scripts/check-i18n.mjs`
 * expands each family and requires every resulting key in BOTH locales; a computed
 * key with no entry here fails the guard, and so does an entry no call builds.
 *
 * `pattern`  the key with `*` where the variable part goes (one `*`, except an open family).
 * `values`   the suffixes, one of:
 *   - `{ file, symbol }`        a union / enum / const array of literals in that file
 *   - `{ file, symbol, prop }`  a const array of objects: the literal `prop` of each
 *   - `{ …, fold }`             members starting with `fold.prefix` collapse to `fold.to`
 *                               (the call maps `armed_home` to the word `armed`)
 *   A `z.enum([...])` const counts as a const array of literals.
 *   - `readonly string[]`       an explicit list. Where the values are a union or const in a
 *                               viewer source, prefer `{ file, symbol }`: an explicit list that
 *                               merely equals the catalog's children only guards en/it parity,
 *                               it cannot notice a new enum member without a key.
 *   - `{ open }`                a hub-sent vocabulary: the viewer cannot enumerate it and the
 *                               call carries a `defaultValue`. The guard lists the family but
 *                               checks no key in it (most have no locale keys at all). Each is a
 *                               hub-phase item (planning#828).
 */
export type DynamicKeyValues =
  | { readonly file: string; readonly symbol: string; readonly prop?: string; readonly keys?: boolean; readonly fold?: { readonly prefix: string; readonly to: string } }
  | readonly string[]
  | { readonly open: string }

export interface DynamicKeyFamily {
  readonly pattern: string
  readonly values: DynamicKeyValues
}

export const DYNAMIC_KEY_FAMILIES: readonly DynamicKeyFamily[] = [
  { pattern: "eventKind.*", values: { open: "hub event-kind vocabulary (src/data/event-label-vocabulary.ts: untranslated kinds fall back to their raw label)" } },
  { pattern: "eventKind.audio-*", values: { open: "hub audio event ids, same vocabulary as eventKind.*" } },
  { pattern: "media.info.*", values: {"file":"src/media/media-watchlist.ts","symbol":"DetailFactKey"} },
  { pattern: "nav.*", values: ["cameras","events","grids","library","list","notifications","settings","videoclips"] },
  { pattern: "v2.accessories.alarmState.*", values: ["arming","pending","triggered"] },
  { pattern: "v2.accessories.armAnywayRejected.*", values: ["expired","unknown-refusal","stale","used"] },
  { pattern: "v2.accessories.armMode.*", values: {"file":"src/data/use-accessory-controls.ts","symbol":"AlarmArmMode"} },
  { pattern: "v2.accessories.climateModes.*", values: {"file":"src/components/camera/accessory-controls/climate-logic.ts","symbol":"HvacMode"} },
  { pattern: "v2.accessories.mediaState.*", values: {"file":"src/data/use-accessory-controls-ext.ts","symbol":"MediaPlayerState"} },
  { pattern: "v2.accessories.timedRun.unit.*", values: {"file":"src/data/timed-run.ts","symbol":"TimedRunUnit"} },
  { pattern: "v2.accessoryPanel.iconCategories.*", values: ["home","accessibility","account","animals","arrows","brands","buildings","charts","communication","connectivity","cursors","design","development","devices","emoji","files","finance","food-beverage","gaming","layout","mail","math","medical","multimedia","nature","navigation","notifications","people","photography","science","seasons","security","shapes","shopping","social","sports","sustainability","text","time","tools","transportation","travel","weather"] },
  { pattern: "v2.activity.hubKind.*", values: { open: "hub job kinds (hub-sent identifier, `defaultValue` shows the raw kind when untranslated)" } },
  { pattern: "v2.activity.state.*", values: {"file":"src/activity/activity-present.ts","symbol":"ActivityRowState"} },
  { pattern: "v2.cameraMenu.density_*", values: {"file":"src/store/settings-store.ts","symbol":"TimelineDensityPreset"} },
  { pattern: "v2.capability.*", values: { open: "hub capability names (`defaultValue` = the capability name)" } },
  { pattern: "v2.clips.export.failure.*", values: { open: "hub export failure codes (the detail is drawn beside it)" } },
  { pattern: "v2.clips.export.profile.*", values: ["high","low"] },
  { pattern: "v2.device.details.storage.*", values: {"file":"src/screens/account/CertificateDetailsSheet.tsx","symbol":"KeyStorageKey"} },
  { pattern: "v2.device.refusal.*", values: ["bad-public-key","code-invalid","other","rate-limited","self-enrollment-disabled","session-ended","step-up-required","unavailable"] },
  { pattern: "v2.events.weekdayShort.*", values: ["sun","mon","tue","wed","thu","fri","sat"] },
  { pattern: "v2.eventsMgmt.*", values: {"file":"src/components/camera/management/EventsManagementPanel.tsx","symbol":"OLDER_THAN_PRESETS","prop":"key"} },
  { pattern: "v2.eventsShare.field_*", values: ["label","time","sublabel","camera","badges","importance"] },
  { pattern: "v2.exports.state.*", values: {"file":"src/data/use-exports.ts","symbol":"ExportState"} },
  { pattern: "v2.kit.job.*", values: ["queued","running","succeeded","failed"] },
  { pattern: "v2.kit.logs.level.*", values: ["error","warn","info","debug"] },
  { pattern: "v2.kit.secret.*", values: ["set","not-set","will-replace","will-clear"] },
  { pattern: "v2.library.macroClass.*", values: ["animal","face","package","person","plate","vehicle"] },
  { pattern: "v2.login.appError.*", values: ["failed","sso-not-linked","sso-state","state-expired","idp-error","idp-failed","provider-mismatch","provider-disabled","second-factor-required","passkey-failed","user-gone","invalid-bridge","not-app-flow","step-up-not-fresh","too-many-requests"] },
  { pattern: "v2.login.webError.*", values: ["failed","expired","cancelled","bad-redirect","wrong-verifier","state-mismatch","too-many-attempts","unreachable"] },
  { pattern: "v2.notifications.pointBody_*", values: {"file":"src/notifications/notifications-row.ts","symbol":"NOTIFICATION_POINT_KEYS"} },
  { pattern: "v2.notifications.pointTitle_*", values: {"file":"src/notifications/notifications-row.ts","symbol":"NOTIFICATION_POINT_KEYS"} },
  { pattern: "v2.notifications.regReason_*", values: ["unreachable","rejected","unauthorized","unsupported","storage"] },
  { pattern: "v2.personalDevice.cadence_*", values: ["move","5","15","30"] },
  { pattern: "v2.navigation.mode.*", values: { open: "hub navigation mode identifier, shown raw when untranslated" } },
  { pattern: "v2.nc.alarm.skipReason.*", values: ["detection-off","muted","offline"] },
  { pattern: "v2.nc.alarm.stateWord.*", values: {"file":"src/data/use-accessory-controls.ts","symbol":"AlarmState","fold":{"prefix":"armed_","to":"armed"}} },
  { pattern: "v2.nc.devicePicker.filter.*", values: ["noType","noArea","noLocation","type","area","location"] },
  { pattern: "v2.nc.deviceType.*", values: { open: "hub device types (`defaultValue`)" } },
  { pattern: "v2.nc.rules.ai.defaultPrompt.*", values: ["occupancy","detection-immediate","detection-track"] },
  { pattern: "v2.nc.rules.editor.*", values: ["addValue","addWindow","advancedConditionsTitle","askVerdictHint","askVerdictLabel","basics","clear","clipHint","clipLabel","clipSpeedHint","clipSpeedLabel","clipSpeedValue","conditionsLabel","cooldownHint","cooldownLabel","create","createTitle","deviceRemoved","deviceStateNone","deviceStateSet","deviceUnknown","devicesEmptyWidens","devicesLoading","devicesUnavailable","dropHint","dropTitle","droppedBy","editTitle","enabledHint","enabledLabel","fixedTrigger","gifHint","gifLabel","hubTooOldToClear","imageLabel","linkedCamerasHint","linkedCamerasLabel","loadError","maxDistance","mediaLabel","missing","nameLabel","namePlaceholder","noCameras","noCamerasRequired","noConditions","noTargets","notConnected","notForTrigger","notForTriggerHint","pickTarget","plateText","postRollLabel","preRollLabel","priorityLabel","profileLabel","readOnly","removeTag","save","sceneGateNone","sceneGateSet","scheduleAlways","scheduleInvert","sensorsEmptyWidens","sensorsUnavailable","showSubjectPathHint","showSubjectPathLabel","showTriggerZoneHint","showTriggerZoneLabel","snoozeAllowGlobalHint","snoozeAllowGlobalLabel","snoozeButtonsLabel","snoozeChosenHint","snoozeDefaultsHint","snoozeExemptHint","snoozeMaxReached","snoozeNoneHint","snoozeResetDefaults","summaryNotKept","targetsLabel","targetsUnavailable","templateBodyLabel","templateHint","templateLabel","templateTitleLabel","throttleLabel","triggerLabel","unknownSection","unlistedTargetsKept","unlistedTargetsRemoved","usersEmpty","usersHint","usersLabel","usersLoading","usersUnavailable","wakeSleepingCameraHint","wakeSleepingCameraLabel"] },
  { pattern: "v2.nc.rules.editor.actions.hook.*.hint", values: {"file":"src/components/notifications/rule-action-form.ts","symbol":"NcHookKey"} },
  { pattern: "v2.nc.rules.editor.actions.hook.*.title", values: {"file":"src/components/notifications/rule-action-form.ts","symbol":"NcHookKey"} },
  { pattern: "v2.nc.rules.editor.actions.icon.*", values: ["light","camera","view","open","close","lock","unlock","acknowledge","dismiss","silence","snooze","play","arm","arm-home","arm-away","arm-night","disarm","alert"] },
  { pattern: "v2.nc.rules.editor.ai.blurb.*", values: ["occupancy","detection-immediate","detection-track"] },
  { pattern: "v2.nc.rules.editor.ai.language.*", values: ["en","it"] },
  { pattern: "v2.nc.rules.editor.commandActorKinds.*", values: ["action","addon","composition","node","scheduler","user"] },
  { pattern: "v2.nc.rules.editor.commandOutcomes.*", values: ["already","confirmed","failed","unconfirmed"] },
  { pattern: "v2.nc.rules.editor.condition.*", values: { open: "hub condition descriptors (`defaultValue` = the hub label)" } },
  { pattern: "v2.nc.rules.editor.conditionHint.*", values: { open: "hub condition descriptors (hint)" } },
  { pattern: "v2.nc.rules.editor.confirm.onTimeout.*", values: ["fire","suppress"] },
  { pattern: "v2.nc.rules.editor.crossing.*", values: ["any","enter","exit"] },
  { pattern: "v2.nc.rules.editor.crossing.*Hint", values: ["any","enter","exit"] },
  { pattern: "v2.nc.rules.editor.dropReason.*.*", values: { open: "hub rule drop reasons: kind x condition" } },
  { pattern: "v2.nc.rules.editor.group.*", values: { open: "hub condition-descriptor groups (`defaultValue`)" } },
  { pattern: "v2.nc.rules.editor.image.*", values: ["none","scene-boxes","crop","clean"] },
  { pattern: "v2.nc.rules.editor.imageHint.*", values: ["none","scene-boxes","crop","clean"] },
  { pattern: "v2.nc.rules.editor.kindBlurb.*", values: ["sensor","occupancy","system","alarm","detection","device-events","mixed","sound"] },
  { pattern: "v2.nc.rules.editor.kindSection.*", values: ["sensor","occupancy","system","alarm","detection","device-events","mixed","sound"] },
  { pattern: "v2.nc.rules.editor.linkedCameras.*", values: ["mosaic","each"] },
  { pattern: "v2.nc.rules.editor.mediaBlurb.*", values: ["alarm","sound"] },
  { pattern: "v2.nc.rules.editor.occupancy.*Label", values: ["count","threshold"] },
  { pattern: "v2.nc.rules.editor.occupancy.op.*", values: ["became-occupied","became-free",">=","<="] },
  { pattern: "v2.nc.rules.editor.phase.*", values: ["delivered","picked-up","both"] },
  { pattern: "v2.nc.rules.editor.problem.*", values: {"file":"src/components/notifications/rule-editor.ts","symbol":"RuleFormProblem"} },
  { pattern: "v2.nc.rules.editor.profile.*", values: ["auto","low","high","mid"] },
  { pattern: "v2.nc.rules.editor.recognition.plates.*", values: {"file":"src/components/notifications/recognition-scope.ts","symbol":"NcRecognitionMode"} },
  { pattern: "v2.nc.rules.editor.recognition.plates.*Hint", values: {"file":"src/components/notifications/recognition-scope.ts","symbol":"NcRecognitionMode"} },
  { pattern: "v2.nc.rules.editor.section.*", values: ["devices","rule","notification","actions","advanced"] },
  { pattern: "v2.nc.rules.editor.sensorTransition.*", values: ["both","cleared","neverFires","raised"] },
  { pattern: "v2.nc.rules.editor.sensorTransition.hint.*", values: ["both","cleared","raised"] },
  { pattern: "v2.nc.rules.editor.source.*", values: ["audio","any","pipeline","onboard","sensor"] },
  { pattern: "v2.nc.rules.editor.systemGroups.*", values: ["addon-updates","addons","alarm","alerts","backups-exports","battery","consumables","detection-blind","device-attention","climate-window","device-command","device-state","motion-noise","nodes","package-llm","recording","rule-health","storage","storage-drain","streams","tanks","updates"] },
  { pattern: "v2.nc.rules.editor.systemKinds.*", values: ["device-online","device-offline","device-disabled","device-enabled","device-battery-low","device-battery-normal","device-consumable-low","device-consumable-normal","stream-online","stream-offline","node-online","node-offline","node-restarting","node-updating","node-inference-unavailable","node-decode-failed","detection-blind","motion-noisy","motion-calm","package-llm-silent","package-llm-answered","device-attention-required","device-attention-resolved","device-command","climate-window-open","recording-stalled","recording-healthy","recording-degraded","storage-location-low","storage-location-critical","storage-location-ok","storage-drain-progress","storage-drain-complete","addon-crash-loop","addon-update-available","server-update-available","wrapper-update-available","addon-updated","server-updated","export-completed","backup-completed","alarm-arm-refused","alarm-check-failed","alarm-arming","alarm-armed","alarm-pending","alarm-triggered","alarm-rearmed","alarm-sensor-bypass","alarm-disarmed","alert-critical","alert-error","alert-critical-resolved","rule-broken","rule-repaired","camera-online","camera-offline","camera-disabled","camera-enabled"] },
  { pattern: "v2.nc.rules.editor.taxonomy.*", values: { open: "hub taxonomy groups (`defaultValue` = the hub label)" } },
  { pattern: "v2.nc.rules.editor.weekday.*", values: {"file":"src/components/notifications/ConditionField.tsx","symbol":"WEEKDAYS","prop":"labelKey"} },
  { pattern: "v2.nc.rules.kind.*", values: {"file":"src/components/notifications/rule-kind-nav.ts","symbol":"NcKindFilter"} },
  { pattern: "v2.nc.rules.kindCreate.*", values: {"file":"src/components/notifications/rule-kind-nav.ts","symbol":"NcKindFilter"} },
  { pattern: "v2.nc.rules.kindEmpty.*", values: {"file":"src/components/notifications/rule-kind-nav.ts","symbol":"NcKindFilter"} },
  { pattern: "v2.nc.rules.mediaBadge.image.*", values: ["none","scene-boxes","crop","clean"] },
  { pattern: "v2.nc.rules.section.*", values: ["timelapse","summary"] },
  { pattern: "v2.nc.rules.section.create.*", values: ["timelapse","summary"] },
  { pattern: "v2.nc.rules.section.empty.*", values: ["timelapse","summary"] },
  { pattern: "v2.nc.rules.summary.devices.*", values: ["all","except","sensorsAll","sensorsExcept","sensorsSome","sensorsSomeExcept","some","someExcept"] },
  { pattern: "v2.nc.rules.summary.notification.*", values: ["default","custom"] },
  { pattern: "v2.nc.snooze.durations.*", values: ["h1","m10","m30"] },
  { pattern: "v2.nc.snooze.remaining.*", values: ["ended","hours","hoursMinutes","minutes"] },
  { pattern: "v2.nc.snooze.scope.*", values: {"file":"src/data/notification-center.ts","symbol":"NcSnoozeScopeSchema"} },
  { pattern: "v2.nc.summary.aiLanguage.*", values: ["en","it"] },
  { pattern: "v2.nc.summary.aiOnFailure.*", values: ["deliver-without-text","skip"] },
  { pattern: "v2.nc.summary.captions.*", values: ["none","tiles","all"] },
  { pattern: "v2.nc.summary.rank.*", values: ["importance","recency","dwell"] },
  { pattern: "v2.nc.templateField.groups.*", values: ["time","sensor","occupancy","system","sound","subject","place","rule","digest","ai"] },
  { pattern: "v2.nc.templateVars.*", values: { open: "hub template variables (`defaultValue`)" } },
  { pattern: "v2.overlay.positions.*", values: {"file":"src/components/camera/overlay/overlay-position.ts","symbol":"OverlayPosition"} },
  { pattern: "v2.playback.tier.*", values: {"file":"src/components/camera/theater/auto-profile-badge.ts","symbol":"AutoProfileTier"} },
  { pattern: "v2.recordMenu.*", values: {"file":"src/recording/record-menu.ts","symbol":"RecordMenuAction"} },
  { pattern: "v2.remote.failure.*", values: {"file":"src/data/use-remote.ts","symbol":"RemotePressFailure"} },
  { pattern: "v2.retrain.class.*", values: {"file":"src/data/retrain-parse.ts","symbol":"RETRAIN_MACROS"} },
  { pattern: "v2.retrain.review.*", values: ["added","adjusted","draft","modelError","reclassified","removed","unchanged"] },
  { pattern: "v2.settings.appIconNames.*", values: ["NeonAmber","NeonCyan","Synthwave","Midnight","Mint","Lava","Gold","Owl","Home","Constellation"] },
  { pattern: "v2.settings.audioOnOpenMode.*", values: {"file":"src/live/audio-on-open.ts","symbol":"AudioOnOpenMode"} },
  { pattern: "v2.settings.audioOnOpenModeHint.*", values: {"file":"src/live/audio-on-open.ts","symbol":"AudioOnOpenMode"} },
  { pattern: "v2.settings.overlaySize*", values: ["Small","Medium","Large"] },
  { pattern: "v2.settings.reelLabelMode*", values: ["Off","Icon","Label"] },
  { pattern: "v2.settings.toolbarDensity.*", values: {"file":"src/components/camera/theater/timeline-scale-tokens.ts","symbol":"ToolbarDensity"} },
  { pattern: "v2.signIn.linked.refused.*", values: { open: "hub refusal reasons (`defaultValue` = the reason)" } },
  { pattern: "v2.signIn.password.problem.*", values: {"file":"src/data/sign-in-methods.ts","symbol":"PasswordFormProblem"} },
  { pattern: "v2.storage.*", values: {"file":"src/components/camera/management/StorageManagementPanel.tsx","symbol":"WINDOW_PRESETS","prop":"key"} },
  { pattern: "v2.theater.filter_*", values: {"file":"src/components/camera/theater/mock-data.ts","symbol":"TimelineBarKind"} },
  { pattern: "v2.theater.lane.*", values: {"file":"src/components/camera/theater/timeline-lanes-layout.ts","symbol":"LaneKey"} },
  { pattern: "v2.tileAction.*", values: {"file":"src/hero/tile-quick-action.ts","symbol":"TileActionLabel"} },
  { pattern: "v2.timeline.dock.*", values: {"file":"src/components/camera/theater/timeline-dock.ts","symbol":"TimelineDock"} },
  { pattern: "v2.tokens.duration.*", values: ["never","1d","7d","30d","90d"] },
  { pattern: "v2.tokens.permission.*", values: ["view","view-talk","admin"] },
  { pattern: "v2.tokens.scope.*", values: ["addon-routes","admin","devices-all-manage","devices-all-view","devices-manage","devices-some-manage","devices-some-view","devices-view","events-view","events-view-talk","grid-view","grid-view-talk","named-manage","named-view","other","preferences"] },
  { pattern: "v2.tracks.debugPreset.*", values: {"file":"src/components/events/track/debug-note-presets.ts","symbol":"PRESET_IDS"} },
  { pattern: "v2.tracks.rescore.verdict.*", values: ["auto-assignable","ambiguous","suggestion","below-threshold","no-eligible-identity","empty-gallery","model-mismatch"] },
  { pattern: "v2.widgets.color.*", values: ["accent","live","info","secured","warning"] },
  { pattern: "v2.widgets.errors.*", values: ["nameRequired","valueRequired","cameraRequired","numberInvalid","deviceRequired","rangeOrder","numberRequired","zoneOrder"] },
  { pattern: "v2.widgets.family.*", values: ["small","medium","accessoryCircular","accessoryRectangular","accessoryInline","accessoryCorner"] },
  { pattern: "v2.widgets.save.*", values: ["invalid","notReady"] },
  { pattern: "v2.widgets.tap.*", values: ["open-device","open-camera-live","open-app","primary-action"] },
  { pattern: "v2.gridPresets.family.*", values: ["medium","large"] },
  { pattern: "v2.gridPresets.density.*", values: ["compact","extended"] },
  { pattern: "v2.widgets.create.title.*", values: ["where","what","value","final"] },
  { pattern: "v2.widgets.create.where.*.title", values: ["home","lock","watch"] },
  { pattern: "v2.widgets.create.where.*.detail", values: ["home","lock","watch"] },
  { pattern: "v2.widgets.create.what.lead.*", values: ["home","lock","watch"] },
  { pattern: "v2.widgets.create.type.*.title", values: ["value","gauge","line","control","camera","list"] },
  { pattern: "v2.widgets.create.type.*.detail", values: ["value","gauge","line","control","camera","list"] },
  { pattern: "v2.widgets.create.value.lead.*", values: ["value","gauge","line","control","camera","list"] },
  { pattern: "v2.widgets.create.variant.*", values: ["number","trend","arc","bar","full","zones","line","area","extremes","bars","state","picture","rows","grid"] },
  { pattern: "v2.widgets.create.window.*", values: ["15m","1h","3h","24h"] },
  { pattern: "v2.widgets.create.role.*", values: ["primary","success","warning","danger","info","live"] },
]
