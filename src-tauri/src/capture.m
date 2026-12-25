#import <AppKit/AppKit.h>
#import <ApplicationServices/ApplicationServices.h>

// Invoked only from the native tray menu. No web-accessible capture endpoint.
static id attribute(AXUIElementRef node, CFStringRef key) {
    CFTypeRef value = NULL;
    AXUIElementCopyAttributeValue(node, key, &value);
    return CFBridgingRelease(value);
}

static void describe(AXUIElementRef node, NSMutableString *text, int depth, int *remaining, NSTimeInterval deadline) {
    if (depth > 12 || --*remaining < 0 || text.length > 10000 || NSDate.timeIntervalSinceReferenceDate > deadline) return;
    NSString *role = attribute(node, kAXRoleAttribute);
    if ([attribute(node, kAXSubroleAttribute) isEqual:@"AXSecureTextField"]) return;
    // Don't collect editable field values. Only copy visible static text and control labels.
    id label = attribute(node, kAXTitleAttribute) ?: attribute(node, kAXDescriptionAttribute);
    if ([role isEqual:@"AXStaticText"]) label = attribute(node, kAXValueAttribute) ?: label;
    if ([label isKindOfClass:NSString.class] && [label length])
        [text appendFormat:@"%@ %@\n", role ?: @"", [label substringToIndex:MIN(350, [label length])]];
    for (id child in attribute(node, kAXChildrenAttribute)) {
        if (*remaining <= 0 || NSDate.timeIntervalSinceReferenceDate > deadline) break;
        describe((__bridge AXUIElementRef)child, text, depth + 1, remaining, deadline);
    }
}

static NSString *windowText(NSDictionary *window) {
    if (!AXIsProcessTrusted()) return @"Accessibility unavailable. Allow Agent Viewer in Privacy & Security → Accessibility.";
    NSString *title = window[(id)kCGWindowName];
    AXUIElementRef app = AXUIElementCreateApplication([window[(id)kCGWindowOwnerPID] intValue]);
    AXUIElementSetMessagingTimeout(app, 0.15);
    NSMutableArray *matches = [NSMutableArray array];
    for (id item in attribute(app, kAXWindowsAttribute)) {
        if (title.length && [attribute((__bridge AXUIElementRef)item, kAXTitleAttribute) isEqual:title]) [matches addObject:item];
    }
    CFRelease(app);
    if (matches.count != 1) return @"Could not uniquely match the selected accessibility window.";
    NSMutableString *text = [NSMutableString string];
    int remaining = 300;
    describe((__bridge AXUIElementRef)matches.firstObject, text, 0, &remaining, NSDate.timeIntervalSinceReferenceDate + 2);
    return text.length ? text : @"No accessible text found.";
}

static void notice(NSString *message) {
    NSAlert *alert = [NSAlert new];
    alert.messageText = message;
    [alert runModal];
}

char *capture_window(void) {
    @autoreleasepool {
        [NSApp activateIgnoringOtherApps:YES];
        if (@available(macOS 10.15, *)) {
            if (!CGPreflightScreenCaptureAccess() && !CGRequestScreenCaptureAccess()) {
                notice(@"Allow Agent Viewer in Privacy & Security → Screen Recording, then reopen the app.");
                return NULL;
            }
        }
        NSArray *list = CFBridgingRelease(CGWindowListCopyWindowInfo(kCGWindowListOptionOnScreenOnly | kCGWindowListExcludeDesktopElements, kCGNullWindowID));
        NSAlert *picker = [NSAlert new];
        picker.messageText = @"Capture a window";
        picker.informativeText = @"Review the screenshot before adding it to your current session.";
        NSView *options = [[NSView alloc] initWithFrame:NSMakeRect(0, 0, 430, 64)];
        NSPopUpButton *menu = [[NSPopUpButton alloc] initWithFrame:NSMakeRect(0, 32, 430, 30)];
        for (NSDictionary *window in list) {
            if ([window[(id)kCGWindowLayer] intValue] || [window[(id)kCGWindowOwnerPID] intValue] == NSProcessInfo.processInfo.processIdentifier) continue;
            NSString *label = [NSString stringWithFormat:@"%@ — %@", window[(id)kCGWindowOwnerName], window[(id)kCGWindowName] ?: @"Untitled"];
            NSMenuItem *item = [[NSMenuItem alloc] initWithTitle:label action:nil keyEquivalent:@""];
            item.representedObject = window;
            [menu.menu addItem:item];
        }
        if (!menu.numberOfItems) { notice(@"No visible application windows found."); return NULL; }
        [menu selectItemAtIndex:0];
        NSButton *include = [NSButton checkboxWithTitle:@"Include accessibility text and control labels" target:nil action:nil];
        [include sizeToFit];
        [options addSubview:menu];
        [options addSubview:include];
        picker.accessoryView = options;
        [picker addButtonWithTitle:@"Capture"];
        [picker addButtonWithTitle:@"Cancel"];
        if ([picker runModal] != NSAlertFirstButtonReturn) return NULL;
        NSDictionary *window = menu.selectedItem.representedObject;
        NSString *folder = [NSTemporaryDirectory() stringByAppendingPathComponent:NSUUID.UUID.UUIDString];
        NSFileManager *fs = NSFileManager.defaultManager;
        if (![fs createDirectoryAtPath:folder withIntermediateDirectories:NO attributes:@{NSFilePosixPermissions:@0700} error:nil]) return NULL;
        NSString *path = [folder stringByAppendingPathComponent:@"window.png"];
        NSTask *task = [NSTask new];
        task.executableURL = [NSURL fileURLWithPath:@"/usr/sbin/screencapture"];
        task.arguments = @[@"-x", @"-o", @"-l", [window[(id)kCGWindowNumber] stringValue], path];
        if ([task launchAndReturnError:nil]) [task waitUntilExit];
        NSData *bytes = [NSData dataWithContentsOfFile:path];
        [fs removeItemAtPath:folder error:nil];
        NSImage *image = [[NSImage alloc] initWithData:bytes];
        if (!image) { notice(@"Window unavailable. Check Screen Recording permission."); return NULL; }
        CGFloat scale = MIN(1, 1920 / MAX(image.size.width, image.size.height));
        NSSize size = NSMakeSize(floor(image.size.width * scale), floor(image.size.height * scale));
        NSBitmapImageRep *bitmap = [[NSBitmapImageRep alloc] initWithBitmapDataPlanes:NULL pixelsWide:size.width pixelsHigh:size.height bitsPerSample:8 samplesPerPixel:3 hasAlpha:NO isPlanar:NO colorSpaceName:NSDeviceRGBColorSpace bytesPerRow:0 bitsPerPixel:0];
        [NSGraphicsContext saveGraphicsState];
        NSGraphicsContext.currentContext = [NSGraphicsContext graphicsContextWithBitmapImageRep:bitmap];
        [image drawInRect:NSMakeRect(0, 0, size.width, size.height)];
        [NSGraphicsContext restoreGraphicsState];
        NSData *jpeg = [bitmap representationUsingType:NSBitmapImageFileTypeJPEG properties:@{NSImageCompressionFactor:@0.87}];
        if (!jpeg.length) return NULL;
        NSString *text = include.state == NSControlStateValueOn ? windowText(window) : @"";
        NSAlert *review = [NSAlert new];
        review.messageText = menu.selectedItem.title;
        review.informativeText = @"Check for sensitive information. This adds to the draft without sending.";
        NSView *view = [[NSView alloc] initWithFrame:NSMakeRect(0,0,520,text.length ? 400 : 280)];
        NSImageView *preview = [[NSImageView alloc] initWithFrame:NSMakeRect(0,text.length ? 120 : 0,520,280)];
        preview.image = image;
        [view addSubview:preview];
        if (text.length) {
            NSScrollView *scroll = [[NSScrollView alloc] initWithFrame:NSMakeRect(0,0,520,115)];
            scroll.hasVerticalScroller = YES;
            NSTextView *labels = [[NSTextView alloc] initWithFrame:scroll.bounds];
            labels.editable = NO;
            labels.string = text;
            scroll.documentView = labels;
            [view addSubview:scroll];
        }
        review.accessoryView = view;
        [review addButtonWithTitle:@"Add to draft"];
        [review addButtonWithTitle:@"Cancel"];
        if ([review runModal] != NSAlertFirstButtonReturn) return NULL;
        NSDictionary *attachment = @{@"id":NSUUID.UUID.UUIDString, @"type":@"blob", @"contextKind":@"image",
            @"displayName":@"Window.jpg", @"text":[NSString stringWithFormat:@"%@\n%@", menu.selectedItem.title, text],
            @"mimeType":@"image/jpeg", @"data":[jpeg base64EncodedStringWithOptions:0]};
        NSData *json = [NSJSONSerialization dataWithJSONObject:attachment options:0 error:nil];
        return json ? strdup([[NSString alloc] initWithData:json encoding:NSUTF8StringEncoding].UTF8String) : NULL;
    }
}

void free_capture(char *text) { free(text); }
