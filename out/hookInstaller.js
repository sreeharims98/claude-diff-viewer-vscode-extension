"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
Object.defineProperty(exports, "__esModule", { value: true });
exports.installHooks = installHooks;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs"));
const path = __importStar(require("path"));
const os = __importStar(require("os"));
const MATCHER = 'Write|Edit|MultiEdit|NotebookEdit';
function addHook(settings, event, matcher, command) {
    settings.hooks = settings.hooks || {};
    settings.hooks[event] = settings.hooks[event] || [];
    const entry = { hooks: [{ type: 'command', command }] };
    if (matcher !== null)
        entry.matcher = matcher;
    const alreadyPresent = settings.hooks[event].some((e) => JSON.stringify(e) === JSON.stringify(entry));
    if (!alreadyPresent)
        settings.hooks[event].push(entry);
}
async function installHooks(context) {
    const claudeDir = path.join(os.homedir(), '.claude');
    const hooksDir = path.join(claudeDir, 'hooks');
    fs.mkdirSync(hooksDir, { recursive: true });
    const sourceHooksDir = path.join(context.extensionPath, 'hooks');
    const captureDiffDest = path.join(hooksDir, 'capture-diff.js');
    const sessionMetaDest = path.join(hooksDir, 'session-meta.js');
    fs.copyFileSync(path.join(sourceHooksDir, 'capture-diff.js'), captureDiffDest);
    fs.copyFileSync(path.join(sourceHooksDir, 'session-meta.js'), sessionMetaDest);
    const settingsPath = path.join(claudeDir, 'settings.json');
    let settings = {};
    if (fs.existsSync(settingsPath)) {
        const raw = fs.readFileSync(settingsPath, 'utf8');
        try {
            settings = raw.trim() ? JSON.parse(raw) : {};
        }
        catch {
            const choice = await vscode.window.showWarningMessage(`${settingsPath} isn't valid JSON. Back it up and start a fresh hooks section?`, 'Back Up & Continue', 'Cancel');
            if (choice !== 'Back Up & Continue') {
                vscode.window.showInformationMessage('Hook install cancelled — settings.json was left untouched.');
                return;
            }
            fs.copyFileSync(settingsPath, `${settingsPath}.bak`);
            settings = {};
        }
    }
    const nodeCmd = (scriptPath) => `node "${scriptPath}"`;
    addHook(settings, 'PreToolUse', MATCHER, nodeCmd(captureDiffDest));
    addHook(settings, 'PostToolUse', MATCHER, nodeCmd(captureDiffDest));
    addHook(settings, 'SessionStart', null, nodeCmd(sessionMetaDest));
    addHook(settings, 'UserPromptSubmit', null, nodeCmd(sessionMetaDest));
    fs.writeFileSync(settingsPath, JSON.stringify(settings, null, 2));
    vscode.window.showInformationMessage('Claude Diff Viewer hooks installed. Diffs from your next Claude Code session will appear in this view automatically — no commits needed.');
}
//# sourceMappingURL=hookInstaller.js.map