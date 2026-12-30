// Counts, for the trial app, who touches the audio of the phone: every change of the shared audio session, every
// request for the microphone and every audio unit, with the library that asked. It is loaded before the app
// (`DYLD_INSERT_LIBRARIES`), so nothing is missed.
#import <AVFAudio/AVFAudio.h>
#import <AudioToolbox/AudioToolbox.h>
#import <dlfcn.h>
#import <objc/runtime.h>

static NSMutableDictionary<NSString *, NSNumber *> *counts;

static void counted(NSString *what, void *caller) {
  Dl_info info;
  NSString *who = dladdr(caller, &info) && info.dli_fname ? @(info.dli_fname).lastPathComponent : @"?";
  NSString *key = [NSString stringWithFormat:@"%@ by %@", what, who];
  @synchronized(counts) { counts[key] = @(counts[key].intValue + 1); }
}

// Swift takes what it declares by symbol name as its own to release.
NSDictionary<NSString *, NSNumber *> *AudioWatchCounts(void) NS_RETURNS_RETAINED;
NSDictionary<NSString *, NSNumber *> *AudioWatchCounts(void) {
  @synchronized(counts) { return [counts copy]; }
}

#define INTERPOSE(mine, theirs) \
  __attribute__((used, section("__DATA,__interpose"))) static struct { const void *a, *b; } mine##_pair = {(const void *)mine, (const void *)theirs}

static OSStatus watchedNew(AudioComponent component, AudioComponentInstance *instance) {
  counted(@"AudioComponentInstanceNew", __builtin_return_address(0));
  return AudioComponentInstanceNew(component, instance);
}
static OSStatus watchedInitialize(AudioUnit unit) {
  counted(@"AudioUnitInitialize", __builtin_return_address(0));
  return AudioUnitInitialize(unit);
}
static OSStatus watchedStart(AudioUnit unit) {
  counted(@"AudioOutputUnitStart", __builtin_return_address(0));
  return AudioOutputUnitStart(unit);
}
INTERPOSE(watchedNew, AudioComponentInstanceNew);
INTERPOSE(watchedInitialize, AudioUnitInitialize);
INTERPOSE(watchedStart, AudioOutputUnitStart);

// Each shape of argument needs its own wrapper: a double does not travel where an object does.
static void watch(NSString *name, id (^wrapper)(SEL, IMP)) {
  SEL selector = NSSelectorFromString(name);
  Method method = class_getInstanceMethod(AVAudioSession.class, selector);
  if (!method) { counted([@"NOT WATCHED " stringByAppendingString:name], (void *)watch); return; }
  method_setImplementation(method, imp_implementationWithBlock(wrapper(selector, method_getImplementation(method))));
}

__attribute__((constructor)) static void start(void) {
  counts = [NSMutableDictionary new];
  typedef NSError *__autoreleasing *Error;
  watch(@"setCategory:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, id a, Error e) { counted(@"setCategory", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, id, Error))was)(me, s, a, e); }; });
  watch(@"setCategory:withOptions:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, id a, NSUInteger o, Error e) { counted(@"setCategory", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, id, NSUInteger, Error))was)(me, s, a, o, e); }; });
  watch(@"setCategory:mode:options:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, id a, id m, NSUInteger o, Error e) { counted(@"setCategory", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, id, id, NSUInteger, Error))was)(me, s, a, m, o, e); }; });
  watch(@"setCategory:mode:routeSharingPolicy:options:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, id a, id m, NSUInteger p, NSUInteger o, Error e) { counted(@"setCategory", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, id, id, NSUInteger, NSUInteger, Error))was)(me, s, a, m, p, o, e); }; });
  watch(@"setMode:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, id a, Error e) { counted(@"setMode", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, id, Error))was)(me, s, a, e); }; });
  watch(@"setActive:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, BOOL a, Error e) { counted(@"setActive", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, BOOL, Error))was)(me, s, a, e); }; });
  watch(@"setActive:withOptions:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, BOOL a, NSUInteger o, Error e) { counted(@"setActive", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, BOOL, NSUInteger, Error))was)(me, s, a, o, e); }; });
  watch(@"overrideOutputAudioPort:error:", ^id(SEL s, IMP was) {
    return ^BOOL(id me, NSUInteger p, Error e) { counted(@"overrideOutputAudioPort", __builtin_return_address(0)); return ((BOOL(*)(id, SEL, NSUInteger, Error))was)(me, s, p, e); }; });
  for (NSString *name in @[@"setPreferredSampleRate:error:", @"setPreferredIOBufferDuration:error:"]) {
    watch(name, ^id(SEL s, IMP was) {
      return ^BOOL(id me, double v, Error e) { counted(name, __builtin_return_address(0)); return ((BOOL(*)(id, SEL, double, Error))was)(me, s, v, e); }; });
  }
  for (NSString *name in @[@"setPreferredInputNumberOfChannels:error:", @"setPreferredOutputNumberOfChannels:error:"]) {
    watch(name, ^id(SEL s, IMP was) {
      return ^BOOL(id me, NSInteger v, Error e) { counted(name, __builtin_return_address(0)); return ((BOOL(*)(id, SEL, NSInteger, Error))was)(me, s, v, e); }; });
  }
  watch(@"requestRecordPermission:", ^id(SEL s, IMP was) {
    return ^(id me, id answer) { counted(@"requestRecordPermission", __builtin_return_address(0)); ((void (*)(id, SEL, id))was)(me, s, answer); }; });
}
