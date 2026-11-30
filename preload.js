// Loads Resolve's scripting bridge. WorkflowIntegration.node is not part of the repo: the installer
// copies it from Resolve's own Developer folder (it ships with DaVinci Resolve Studio).
const path = require('path');
const WorkflowIntegration = require(path.join(__dirname, 'WorkflowIntegration.node'));
const PLUGIN_ID = 'com.fivesflip.resolvetools';

let resolveObj = null;
window.GetResolveInterface = function () {
  if (resolveObj) return resolveObj;
  if (!WorkflowIntegration.Initialize(PLUGIN_ID)) return null;
  resolveObj = WorkflowIntegration.GetResolve() || null;
  return resolveObj;
};
window.CleanupResolveInterface = function () {
  try { WorkflowIntegration.CleanUp(); } catch (e) {}
};
