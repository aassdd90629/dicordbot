function doPost(e) {

    try {

        const data = JSON.parse(e.postData.contents);

        const groupName = data.group;
        const dateText = data.date;
        const timeText = data.time;

        const ss = SpreadsheetApp.getActiveSpreadsheet();

        //----------------------------------
        // 0604 -> 6/4
        //----------------------------------

        const month = parseInt(dateText.substring(0, 2));
        const day = parseInt(dateText.substring(2, 4));

        const targetPrefix = `${month}/${day}`;

        const sheet = ss.getSheets().find(
            s => s.getName().startsWith(targetPrefix)
        );

        if (!sheet) {
            return ContentService
                .createTextOutput(
                    JSON.stringify({
                        success: false,
                        message: `找不到工作表 ${targetPrefix}`
                    })
                )
                .setMimeType(ContentService.MimeType.JSON);
        }

        //----------------------------------
        // 2100 -> 21:00
        //----------------------------------

        const targetTime =
            timeText.substring(0, 2) +
            ":" +
            timeText.substring(2, 4);

        //----------------------------------
        // F欄搜尋時間
        //----------------------------------

        const lastRow = sheet.getLastRow();

        const times = sheet
            .getRange(1, 6, lastRow, 1)
            .getDisplayValues();

        let targetRow = -1;

        for (let i = 0; i < times.length; i++) {

            if (times[i][0] === targetTime) {
                targetRow = i + 1;
                break;
            }

        }

        if (targetRow === -1) {

            return ContentService
                .createTextOutput(
                    JSON.stringify({
                        success: false,
                        message: `找不到時間 ${targetTime}`
                    })
                )
                .setMimeType(ContentService.MimeType.JSON);
        }

        //----------------------------------
        // D欄寫入班名
        //----------------------------------

        sheet
            .getRange(targetRow, 4)
            .setValue(groupName);

        return ContentService
            .createTextOutput(
                JSON.stringify({
                    success: true,
                    message: `${sheet.getName()} ${targetTime} 已填入 ${groupName}`
                })
            )
            .setMimeType(ContentService.MimeType.JSON);

    } catch (err) {

        return ContentService
            .createTextOutput(
                JSON.stringify({
                    success: false,
                    message: err.toString()
                })
            )
            .setMimeType(ContentService.MimeType.JSON);

    }
}