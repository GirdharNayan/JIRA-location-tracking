/**
 * 1. INITIAL SETUP
 * RUN THIS ONCE in the script editor before testing so your credentials are securely saved.
 */
function setupScriptCredentials() {
  const scriptProperties = PropertiesService.getScriptProperties();

  // Storing the service account email and your updated Jira API token
  scriptProperties.setProperty('JIRA_EMAIL', 'user email');
  scriptProperties.setProperty('JIRA_KEY', ' ');

  console.log("✅ Credentials successfully locked into Script Properties.");
}

/**
 * 2. WEBHOOK ENTRY POINT
 * This runs automatically when a POST request is sent by Jira's automation engine.
 */
function doPost(e) {
  try {
    // Decode data sent in the webhook payload
    let data = JSON.parse(e.postData.contents);
    let email = data.email;
    let ticket = data.ticket;

    if (!email || !ticket) {
      return ContentService.createTextOutput(JSON.stringify({ error: "Missing 'email' or 'ticket' in payload" }))
                           .setMimeType(ContentService.MimeType.JSON);
    }

    // Get user's country/office location from Google Admin Directory
    let location = getOfficeLocation(email);

    // Format string (replaces spaces with underscores)
    let formattedLocation = replaceSpacesWithDash(location);

    // Update custom label field in Jira via PUT request
    updateLocationField(ticket, formattedLocation);

    return ContentService.createTextOutput(JSON.stringify({ status: "Success", message: `Location '${formattedLocation}' mapped to ${ticket}` }))
                         .setMimeType(ContentService.MimeType.JSON);
  }
  catch(error) {
    console.error(`Webhook Execution Failure: ${error.toString()}`);
    return ContentService.createTextOutput(JSON.stringify({ status: "Error", exception: error.toString() }))
                         .setMimeType(ContentService.MimeType.JSON);
  }
}

/**
 * 3. GOOGLE DIRECTORY LOOKUP
 * Fetches the user's location based on their email. Requires 'AdminDirectory' advanced service.
 */
function getOfficeLocation(email) {
  try {
    const user = AdminDirectory.Users.get(email, { projection: 'full' });

    // Safely traverse custom schemas down to the Country field
    const officeLocation = user.customSchemas?.Organization?.Country || "N/A";
    return officeLocation;
  } catch (e) {
    console.warn(`Could not fetch directory details for ${email}: ${e.message}`);
    return "N/A";
  }
}

/**
 * 4. STRING FORMATTING HELPER
 * Ensures string spaces are modified cleanly into underscores.
 */
function replaceSpacesWithDash(inputString) {
  if (typeof inputString !== 'string') {
    return "N/A";
  }
  return inputString.replace(/\s+/g, '_');
}

/**
 * 5. JIRA FIELD UPDATER
 * Generates Base64 basic authentication and fires a PUT call to overwrite customfield_18093.
 */
function updateLocationField(issue, location) {
  const props = PropertiesService.getScriptProperties();
  const jiraEmail = props.getProperty('JIRA_EMAIL');
  const jiraKey = props.getProperty('JIRA_KEY');

  if (!jiraEmail || !jiraKey) {
    throw new Error("Missing credentials. Please run setupScriptCredentials first.");
  }

  const url = `https://companyname.atlassian.net/rest/api/3/issue/${issue}`;

  // Basic Auth Fix: Correct format is Base64(email:api_token)
  const rawAuthString = `${jiraEmail}:${jiraKey}`;
  const encodedAuth = Utilities.base64Encode(rawAuthString);

  const apiHeaders = {
    "Content-Type": "application/json",
    "Accept": "application/json",
    "Authorization": "Basic " + encodedAuth
  };

  const payload = {
    "fields": {
      "customfield_18093": [location] // Array wrapper since it is a label field
    }
  };

  const options = {
    method: "put",
    headers: apiHeaders,
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  const response = UrlFetchApp.fetch(url, options);
  const responseCode = response.getResponseCode();
  const responseBody = response.getContentText();

  // Jira responds with 204 No Content when an issue PUT request succeeds
  if (responseCode !== 204) {
    throw new Error(`Jira API Error [${responseCode}]: ${responseBody}`);
  }

  return true;
}
