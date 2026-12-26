#import <UIKit/UIKit.h>
#import <objc/runtime.h>
// Debug only, linked into the test build of the content extension: tells the stand-in hub every touch that begins or ends in the
// extension and every UIKit action that fires, so a test can say what a drag pressed. SwiftUI buttons show as their requests.
static void swap(Class c, SEL a, SEL b) { method_exchangeImplementations(class_getInstanceMethod(c, a), class_getInstanceMethod(c, b)); }
static void tell(NSString *text) {
  static NSURLSession *session;
  static dispatch_once_t once;
  dispatch_once(&once, ^{ session = [NSURLSession sessionWithConfiguration:NSURLSessionConfiguration.ephemeralSessionConfiguration]; });
  NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:[NSURL URLWithString:@"https://localhost:18618/probe"]];
  request.HTTPMethod = @"POST";
  request.HTTPBody = [text dataUsingEncoding:NSUTF8StringEncoding];
  [[session dataTaskWithRequest:request] resume];
}
static NSString *name(id object) { return [NSStringFromClass([object class]) componentsSeparatedByString:@"."].lastObject; }

@implementation UIWindow (TapCheck)
+ (void)load {
  swap(self, @selector(sendEvent:), @selector(tapCheck_sendEvent:));
  swap(UIControl.class, @selector(sendAction:), @selector(tapCheck_sendAction:));
  swap(UIControl.class, @selector(sendAction:to:forEvent:), @selector(tapCheck_sendAction:to:forEvent:));
  for (NSString *view in @[ @"PushKitNotificationContent.ReviewCanvasView", @"PushKitNotificationContent.HeaderView" ]) {
    Class owner = NSClassFromString(view);
    Method tapped = class_getInstanceMethod(owner, NSSelectorFromString(@"tapped:")) ?: class_getInstanceMethod(owner, NSSelectorFromString(@"tapped"));
    if (!tapped) { tell([NSString stringWithFormat:@"touch probe-missing %@", view]); continue; }
    void (*original)(id, SEL, id) = (void (*)(id, SEL, id))method_getImplementation(tapped);
    SEL selector = method_getName(tapped);
    method_setImplementation(tapped, imp_implementationWithBlock(^(id me, id sender) {
      tell([NSString stringWithFormat:@"press %@", name(me)]);
      original(me, selector, sender);
    }));
  }
}
- (void)tapCheck_sendEvent:(UIEvent *)event {
  if (event.type == UIEventTypeTouches) for (UITouch *touch in event.allTouches) {
    if (touch.phase != UITouchPhaseBegan && touch.phase != UITouchPhaseEnded && touch.phase != UITouchPhaseCancelled) continue;
    CGPoint inView = [touch locationInView:touch.view];
    CGPoint screen = [touch.window convertPoint:[touch locationInView:nil] toCoordinateSpace:touch.window.screen.coordinateSpace];
    CGPoint content = [touch.window convertPoint:CGPointZero toCoordinateSpace:touch.window.screen.coordinateSpace];
    tell([NSString stringWithFormat:@"touch %@ screen=%.0f,%.0f content=%.1f inView=%.0f,%.0f %@",
      touch.phase == UITouchPhaseBegan ? @"began" : touch.phase == UITouchPhaseEnded ? @"ended" : @"cancelled",
      screen.x, screen.y, content.y, inView.x, inView.y, name(touch.view)]);
  }
  [self tapCheck_sendEvent:event];
}
@end

@implementation UIControl (TapCheck)
- (void)tapCheck_sendAction:(UIAction *)action {
  tell([NSString stringWithFormat:@"press %@ %@", name(self), self.accessibilityLabel ?: @""]);
  [self tapCheck_sendAction:action];
}
- (void)tapCheck_sendAction:(SEL)action to:(id)target forEvent:(UIEvent *)event {
  // Not the bookkeeping of a slider's own touch.
  if (action != @selector(sendAction:)) tell([NSString stringWithFormat:@"%@ %@ %@", [self isKindOfClass:UISlider.class] ? @"slide" : @"press", name(self), NSStringFromSelector(action)]);
  [self tapCheck_sendAction:action to:target forEvent:event];
}
@end
