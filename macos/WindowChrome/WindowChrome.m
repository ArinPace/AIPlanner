#import <AppKit/AppKit.h>

// This small AppKit bundle only positions the actual system window buttons.
// Empty space must pass mouse events through to Catalyst/WebKit underneath.
@interface FlowTrafficLightsView : NSView
@end
@implementation FlowTrafficLightsView
- (BOOL)isFlipped { return YES; }
- (NSView *)hitTest:(NSPoint)point {
    NSView *hit = [super hitTest:point];
    return hit == self ? nil : hit;
}
@end

@interface FlowWindowChrome : NSObject
@property (weak) NSWindow *window;
@property (strong) FlowTrafficLightsView *lights;
@property (strong) NSArray<NSButton *> *buttons;
@property (strong) NSArray<NSView *> *originalParents;
@property (strong) NSArray<NSValue *> *originalFrames;
@property CGFloat centerY;
@property BOOL transitioning;
@end

@implementation FlowWindowChrome
- (void)configureWithTitle:(NSString *)title centerY:(NSNumber *)centerY {
    NSWindow *window = self.window;
    if (!window) {
        for (NSWindow *candidate in NSApp.windows) {
            if ([candidate.title isEqualToString:title] && candidate.contentView) { window = candidate; break; }
        }
        if (!window) return;
        self.window = window;
        window.titleVisibility = NSWindowTitleHidden;
        window.titlebarAppearsTransparent = YES;
        window.acceptsMouseMovedEvents = YES;
        self.lights = [[FlowTrafficLightsView alloc] initWithFrame:NSZeroRect];
        NSMutableArray *buttons = [NSMutableArray array];
        NSMutableArray *parents = [NSMutableArray array];
        NSMutableArray *frames = [NSMutableArray array];
        for (NSNumber *type in @[@(NSWindowCloseButton), @(NSWindowMiniaturizeButton), @(NSWindowZoomButton)]) {
            NSButton *button = [window standardWindowButton:type.integerValue];
            if (button && button.superview) {
                [buttons addObject:button]; [parents addObject:button.superview]; [frames addObject:[NSValue valueWithRect:button.frame]];
            }
        }
        self.buttons = buttons; self.originalParents = parents; self.originalFrames = frames;
        NSNotificationCenter *nc = NSNotificationCenter.defaultCenter;
        [nc addObserver:self selector:@selector(windowChanged:) name:NSWindowDidResizeNotification object:window];
        [nc addObserver:self selector:@selector(willEnterFullScreen:) name:NSWindowWillEnterFullScreenNotification object:window];
        [nc addObserver:self selector:@selector(didChangeFullScreen:) name:NSWindowDidEnterFullScreenNotification object:window];
        [nc addObserver:self selector:@selector(willExitFullScreen:) name:NSWindowWillExitFullScreenNotification object:window];
        [nc addObserver:self selector:@selector(didChangeFullScreen:) name:NSWindowDidExitFullScreenNotification object:window];
    }
    self.centerY = centerY.doubleValue;
    [self layoutLights];
}
- (void)restoreLights {
    for (NSUInteger i = 0; i < self.buttons.count; ++i) {
        NSButton *button = self.buttons[i];
        if (button.superview == self.lights) {
            [self.originalParents[i] addSubview:button];
            button.frame = self.originalFrames[i].rectValue;
        }
    }
    [self.lights removeFromSuperview];
}
- (void)layoutLights {
    NSWindow *window = self.window;
    if (!window || self.transitioning || (window.styleMask & NSWindowStyleMaskFullScreen)) return;
    NSView *root = window.contentView.superview;
    if (!root) return;
    CGFloat height = self.centerY + 20;
    self.lights.frame = NSMakeRect(0, root.isFlipped ? 0 : NSHeight(root.bounds) - height, 94, height);
    if (self.lights.superview != root) [root addSubview:self.lights positioned:NSWindowAbove relativeTo:nil];
    for (NSUInteger i = 0; i < self.buttons.count; ++i) {
        NSButton *button = self.buttons[i];
        if (button.superview != self.lights) [self.lights addSubview:button];
        NSRect frame = self.originalFrames[i].rectValue;
        // Keep AppKit's native button size and spacing, with a little edge inset.
        frame.origin.x = 20 + i * 23;
        frame.origin.y = self.centerY - NSHeight(frame) / 2;
        button.frame = frame;
    }
}
- (void)windowChanged:(NSNotification *)notification { [self layoutLights]; }
- (void)willEnterFullScreen:(NSNotification *)notification { self.transitioning = YES; [self restoreLights]; }
- (void)willExitFullScreen:(NSNotification *)notification { self.transitioning = YES; }
- (void)didChangeFullScreen:(NSNotification *)notification {
    self.transitioning = NO;
    dispatch_async(dispatch_get_main_queue(), ^{ [self layoutLights]; });
}
- (void)dealloc { [NSNotificationCenter.defaultCenter removeObserver:self]; }
@end
