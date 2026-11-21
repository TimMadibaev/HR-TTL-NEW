/*
 * TTL HR approved-template builder
 * Version: 1.2.1
 *
 * Creates a new production copy from the legacy ID.indd design. The source is
 * never overwritten. Paths are supplied through app.scriptArgs or selected by
 * the operator. The script refuses existing output and preview files.
 */

#target "InDesign"

var TTL_PRESET_NAME = "TTL HR ID PDF";
var TTL_BLUE_CMYK = [100, 60, 0, 20];
var TTL_MM_TO_PT = 72 / 25.4;

function die(message) { throw new Error("TTL HR template preparation: " + message); }
function mm(value) { return value * TTL_MM_TO_PT; }
function bounds(top, left, bottom, right) { return [mm(top), mm(left), mm(bottom), mm(right)]; }
function usePointCoordinates(document) {
    document.viewPreferences.horizontalMeasurementUnits = MeasurementUnits.POINTS;
    document.viewPreferences.verticalMeasurementUnits = MeasurementUnits.POINTS;
    document.viewPreferences.rulerOrigin = RulerOrigin.PAGE_ORIGIN;
}
function scriptArgument(name) {
    try { return String(app.scriptArgs.getValue(name) || ""); }
    catch (ignore) { return ""; }
}

function notify(message) {
    if (scriptArgument("ttl_silent") !== "1") alert(message);
}

function writeResult(status, message) {
    var path = scriptArgument("ttl_result_path");
    if (!path) return;
    var file = new File(path);
    file.encoding = "UTF-8";
    if (!file.open("w")) return;
    file.write(status + "\n" + message);
    file.close();
}

function sourceFile() {
    var configured = scriptArgument("ttl_source_path");
    if (configured) return new File(configured);
    if (app.documents.length > 0 && app.activeDocument.saved) return new File(app.activeDocument.fullName);
    return File.openDialog("Select the legacy TTL ID.indd source", "Adobe InDesign:*.indd");
}

function outputFile(source) {
    var configured = scriptArgument("ttl_output_path");
    if (configured) return new File(configured);
    return new File(source.parent.fsName + "/ttl-employee-id-v1.indd");
}

function previewFile(output) {
    var configured = scriptArgument("ttl_preview_path");
    if (configured) return new File(configured);
    return new File(output.parent.fsName + "/ttl-employee-id-v1-preview.pdf");
}

function swatch(document, names) {
    for (var index = 0; index < names.length; index++) {
        var item = document.swatches.itemByName(names[index]);
        if (item.isValid) return item;
    }
    die("Required swatch is unavailable: " + names.join(", "));
}

function ensureBlue(document) {
    var color = document.colors.itemByName("TTL HR Blue");
    if (!color.isValid) color = document.colors.add({
        name: "TTL HR Blue", model: ColorModel.PROCESS, space: ColorSpace.CMYK, colorValue: TTL_BLUE_CMYK
    });
    return color;
}

function findFont(family, style) {
    var direct = app.fonts.itemByName(family + "\t" + style);
    if (direct.isValid) return direct;
    for (var index = 0; index < app.fonts.length; index++) {
        var font = app.fonts[index];
        try {
            if (String(font.fontFamily) === family && String(font.fontStyleName) === style) return font;
        } catch (ignore) {}
    }
    die("Required font is unavailable: " + family + " " + style);
}

function clearLegacyPlaceholders(document) {
    app.findGrepPreferences = NothingEnum.NOTHING;
    app.changeGrepPreferences = NothingEnum.NOTHING;
    app.findGrepPreferences.findWhat = "\\{\\{[^}]+\\}\\}";
    var matches = document.findGrep();
    app.findGrepPreferences = NothingEnum.NOTHING;
    if (matches.length < 10) die("Legacy placeholders were not found; refusing to change an unknown template.");
    var frames = {};
    for (var index = 0; index < matches.length; index++) {
        if (matches[index].parentTextFrames.length > 0) {
            var frame = matches[index].parentTextFrames[0];
            frames[String(frame.id)] = frame;
        }
    }
    var cleared = 0;
    for (var id in frames) {
        if (Object.prototype.hasOwnProperty.call(frames, id)) {
            frames[id].remove();
            cleared++;
        }
    }
    if (cleared < 6) die("Too few legacy text frames were identified; source layout is not the approved baseline.");
    return { placeholders: matches.length, frames: cleared };
}

function configureText(frame, font, pointSize, leading, fill, alignment) {
    frame.textFramePreferences.insetSpacing = 0;
    frame.textFramePreferences.verticalJustification = VerticalJustification.CENTER_ALIGN;
    frame.strokeWeight = 0;
    var text = frame.texts[0];
    text.appliedFont = font;
    text.pointSize = pointSize;
    text.leading = leading;
    text.fillColor = fill;
    text.justification = alignment;
    text.hyphenation = false;
}

function addText(page, layer, label, text, box, font, pointSize, leading, fill, alignment) {
    var frame = page.textFrames.add();
    frame.itemLayer = layer;
    frame.geometricBounds = box;
    frame.label = label || "ttl.static";
    frame.contents = text;
    configureText(frame, font, pointSize, leading, fill, alignment);
    return frame;
}

function addGraphic(page, layer, label, box, fill) {
    var frame = page.rectangles.add();
    frame.itemLayer = layer;
    frame.geometricBounds = box;
    frame.label = label;
    frame.strokeWeight = 0;
    frame.fillColor = fill;
    return frame;
}

function isNear(value, expected) { return Math.abs(value - expected) < mm(0.8); }

function claimLegacyPhotoFrame(page, layer, label, offset, none) {
    var expected = bounds(18.6, offset + 58.2, 58.6, offset + 88.2);
    var items = page.allPageItems;
    for (var index = 0; index < items.length; index++) {
        var frame = items[index];
        var box = frame.geometricBounds;
        if (isNear(box[0], expected[0]) && isNear(box[1], expected[1]) &&
            isNear(box[2], expected[2]) && isNear(box[3], expected[3])) {
            try { while (frame.allGraphics.length > 0) frame.allGraphics[0].remove(); } catch (ignoreGraphics) {}
            frame.label = label;
            frame.strokeWeight = 0;
            frame.fillColor = none;
            return frame;
        }
    }
    die("Legacy photo frame was not found for " + label + ".");
}

function addPanel(document, page, layer, language, offset, medium, semibold, blue, paper, none) {
    var isTajik = language === "tg";
    var prefix = "ttl." + language + ".";
    addText(page, layer, "ttl.static", isTajik ? "\u0428\u0430\u04b3\u043e\u0434\u0430\u0442\u043d\u043e\u043c\u0430 \u2116" : "\u0423\u0434\u043e\u0441\u0442\u043e\u0432\u0435\u0440\u0435\u043d\u0438\u0435 \u2116",
        bounds(6.0, offset + 34.0, 15.0, offset + 78.5), semibold, 11.5, 12.5, paper, Justification.RIGHT_ALIGN);
    addText(page, layer, prefix + "employee_code", "",
        bounds(6.0, offset + 78.0, 15.0, offset + 89.0), semibold, 12, 13, paper, Justification.LEFT_ALIGN);
    addText(page, layer, prefix + "full_name", "",
        bounds(20.0, offset + 4.5, 30.5, offset + 59.5), semibold, 10.5, 11.5, blue, Justification.CENTER_ALIGN);
    addText(page, layer, prefix + "department", "",
        bounds(30.7, offset + 17.0, 36.5, offset + 59.5), medium, 6.5, 7.1, blue, Justification.CENTER_ALIGN);
    addText(page, layer, prefix + "position", "",
        bounds(36.3, offset + 17.0, 42.0, offset + 59.5), medium, 6.5, 7.1, blue, Justification.CENTER_ALIGN);

    addText(page, layer, "ttl.static", isTajik ? "\u0421\u0430\u043d\u0430\u0438 \u0434\u043e\u0434\u0430\u043d\u0438:" : "\u0414\u0430\u0442\u0430 \u0432\u044b\u0434\u0430\u0447\u0438:",
        bounds(44.5, offset + 18.0, 49.5, offset + (isTajik ? 47.0 : 41.0)), medium,
        isTajik ? 6.2 : 6.7, 7.5, blue, Justification.LEFT_ALIGN);
    addText(page, layer, prefix + "issue_date", "",
        bounds(44.5, offset + (isTajik ? 46.0 : 40.0), 49.5, offset + 59.5), medium, 6.7, 7.5, blue, Justification.LEFT_ALIGN);
    addText(page, layer, "ttl.static", isTajik ? "\u041c\u0443\u04b3\u043b\u0430\u0442\u0438 \u0442\u043e:" : "\u0414\u0435\u0439\u0441\u0442\u0432. \u043f\u043e:",
        bounds(50.0, offset + 18.0, 55.0, offset + 40.0), medium, 6.7, 7.5, blue, Justification.LEFT_ALIGN);
    addText(page, layer, prefix + "valid_until", "",
        bounds(50.0, offset + 39.0, 55.0, offset + 59.5), medium, 6.7, 7.5, blue, Justification.LEFT_ALIGN);

    addGraphic(page, layer, prefix + "qr_url", bounds(46.8, offset + 3.0, 59.8, offset + 16.0), paper);
    claimLegacyPhotoFrame(page, layer, prefix + "photo", offset, none);
}

function labelledItems(document, label) {
    var found = [];
    var items = document.allPageItems;
    for (var index = 0; index < items.length; index++) {
        try { if (String(items[index].label) === label) found.push(items[index]); }
        catch (ignore) {}
    }
    return found;
}

function requireLabels(document) {
    var fields = ["employee_code", "full_name", "department", "position", "issue_date", "valid_until", "qr_url", "photo"];
    for (var languageIndex = 0; languageIndex < 2; languageIndex++) {
        var language = languageIndex === 0 ? "ru" : "tg";
        for (var fieldIndex = 0; fieldIndex < fields.length; fieldIndex++) {
            var label = "ttl." + language + "." + fields[fieldIndex];
            if (labelledItems(document, label).length !== 1) die("Template must contain exactly one item labelled " + label + ".");
        }
    }
}

function ensurePreset() {
    var preset = app.pdfExportPresets.itemByName(TTL_PRESET_NAME);
    if (!preset.isValid) {
        var base = app.pdfExportPresets.itemByName("[PDF/X-4:2008]");
        if (!base.isValid) die("Base PDF/X-4:2008 preset is unavailable.");
        preset = base.duplicate();
        preset.name = TTL_PRESET_NAME;
    }
    try { preset.useDocumentBleedWithPDF = true; } catch (ignoreBleed) {}
    try { preset.cropMarks = true; } catch (ignoreCrop) {}
    try { preset.bleedMarks = false; } catch (ignoreBleedMarks) {}
    try { preset.colorBars = false; } catch (ignoreBars) {}
    try { preset.registrationMarks = false; } catch (ignoreRegistration) {}
    try { preset.pageInformationMarks = false; } catch (ignoreInfo) {}
    return preset;
}

function setLabelText(document, label, value) {
    var items = labelledItems(document, label);
    if (items.length !== 1) die("Cannot set preview value for " + label + ".");
    items[0].contents = value;
}

function createPreview(document, preview, preset) {
    var values = {
        "ttl.ru.employee_code": "0127", "ttl.ru.full_name": "\u041c\u0410\u0414\u0418\u0411\u0410\u0415\u0412 \u0422\u0418\u041c\u0423\u0420 \u0410\u041b\u0415\u041a\u0421\u0410\u041d\u0414\u0420\u041e\u0412\u0418\u0427",
        "ttl.ru.department": "\u0421\u043b\u0443\u0436\u0431\u0430 \u0438\u043d\u0444\u043e\u0440\u043c\u0430\u0446\u0438\u043e\u043d\u043d\u044b\u0445 \u0442\u0435\u0445\u043d\u043e\u043b\u043e\u0433\u0438\u0439", "ttl.ru.position": "\u0413\u043b\u0430\u0432\u043d\u044b\u0439 \u0441\u043f\u0435\u0446\u0438\u0430\u043b\u0438\u0441\u0442",
        "ttl.ru.issue_date": "21.11.2026", "ttl.ru.valid_until": "21.11.2027",
        "ttl.tg.employee_code": "0127", "ttl.tg.full_name": "\u041c\u0410\u0414\u0418\u0411\u0410\u0415\u0412 \u0422\u0418\u041c\u0423\u0420 \u0410\u041b\u0415\u041a\u0421\u0410\u041d\u0414\u0420\u041e\u0412\u0418\u0427",
        "ttl.tg.department": "\u0425\u0430\u0434\u0430\u043c\u043e\u0442\u0438 \u0442\u0435\u0445\u043d\u043e\u043b\u043e\u0433\u0438\u044f\u04b3\u043e\u0438 \u0438\u0442\u0442\u0438\u043b\u043e\u043e\u0442\u04e3", "ttl.tg.position": "\u041c\u0443\u0442\u0430\u0445\u0430\u0441\u0441\u0438\u0441\u0438 \u0430\u0441\u043e\u0441\u04e3",
        "ttl.tg.issue_date": "21.11.2026", "ttl.tg.valid_until": "21.11.2027"
    };
    for (var key in values) if (Object.prototype.hasOwnProperty.call(values, key)) setLabelText(document, key, values[key]);
    labelledItems(document, "ttl.ru.qr_url")[0].createHyperlinkQRCode("https://hr.madibaev.online/verify/sample");
    labelledItems(document, "ttl.tg.qr_url")[0].createHyperlinkQRCode("https://hr.madibaev.online/verify/sample");
    var textFrames = document.textFrames;
    for (var index = 0; index < textFrames.length; index++) {
        if (textFrames[index].overflows) die("Preview text is overset in frame " + textFrames[index].label + ".");
    }
    document.exportFile(ExportFormat.PDF_TYPE, preview, false, preset);
    for (var attempt = 0; attempt < 120 && (!preview.exists || preview.length < 5); attempt++) $.sleep(250);
    if (!preview.exists || preview.length < 5) die("Preview PDF was not created.");
}

function main() {
    var source = sourceFile();
    if (!source || !source.exists) die("Source ID.indd was not selected or does not exist.");
    var output = outputFile(source);
    var preview = previewFile(output);
    if (output.exists) die("Output already exists; refusing to overwrite: " + output.fsName);
    if (preview.exists) die("Preview already exists; refusing to overwrite: " + preview.fsName);

    var sourceDocument = app.open(source);
    sourceDocument.saveACopy(output);
    sourceDocument.close(SaveOptions.NO);
    var document = app.open(output);
    try {
        usePointCoordinates(document);
        if (document.pages.length !== 1) die("Expected exactly one 180 x 60 mm page.");
        var page = document.pages[0];
        if (Math.abs(page.bounds[3] - page.bounds[1] - mm(180)) > 0.2 ||
            Math.abs(page.bounds[2] - page.bounds[0] - mm(60)) > 0.2) die("Source page must be 180 x 60 mm.");
        if (Math.abs(document.documentPreferences.documentBleedTopOffset - mm(5)) > 0.2) die("Source bleed must be 5 mm.");

        var cleared = clearLegacyPlaceholders(document);
        var layer = document.layers.add({name: "TTL HR Dynamic"});
        var medium = findFont("Montserrat", "Medium");
        var semibold = findFont("Montserrat", "SemiBold");
        var blue = ensureBlue(document);
        var paper = swatch(document, ["Paper", "[Paper]"]);
        var none = swatch(document, ["None", "[None]"]);
        addPanel(document, page, layer, "ru", 0, medium, semibold, blue, paper, none);
        addPanel(document, page, layer, "tg", 90, medium, semibold, blue, paper, none);
        requireLabels(document);
        var preset = ensurePreset();
        document.save();
        createPreview(document, preview, preset);
        document.close(SaveOptions.NO);
        var success = "Template: " + output.fsName + "\nPreview: " + preview.fsName +
            "\nLegacy placeholders cleared: " + cleared.placeholders;
        writeResult("OK", success);
        notify("TTL HR template prepared.\n\n" + success);
    } catch (error) {
        try { document.close(SaveOptions.NO); } catch (ignoreClose) {}
        throw error;
    }
}

try { main(); }
catch (error) {
    var detail = String(error && error.message ? error.message : error);
    if (error && error.line) detail += "\nLine: " + error.line;
    if (error && error.fileName) detail += "\nFile: " + error.fileName;
    writeResult("ERROR", detail);
    throw error;
}
