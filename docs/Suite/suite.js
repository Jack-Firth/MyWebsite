/* Suite moved to Forge. Pages that still load ../Suite/suite.js get the shared script from its new home. */
document.write('<script src="'+document.currentScript.src.replace(/Suite\/suite\.js(\?.*)?$/,'Forge/suite.js')+'"><\/script>');
